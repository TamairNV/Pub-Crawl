"""Crawl photos and videos: upload (chunked), a light copy for fast downloads, list, zip download, delete.

Ideas borrowed from the share gallery (share.tamairnv.co.uk): chunked uploads under Cloudflare's 100 MB cap,
thumbnails for the grid, a smaller copy for viewing and saving, and one streamed zip for "download these".

Storage (same folder and Photo rows as before, so old crawls keep working):
  static/uploads/<uuid>.jpg   photo, upright, longest side <= PHOTO_MAX px, JPEG q82, no EXIF (no GPS in the file)
  static/uploads/<uuid>.mp4   video, H.264 <= 1080p, AAC, faststart
  static/uploads/thumbs/<uuid>.jpg   grid thumbnail
Capture time and GPS (if the phone had them) go in the Photo row, not in the file.

Anyone in the crawl can upload (players, guests, refs) as long as the crawl's plan includes photos.
Free crawls: photos for hunt photo missions still upload (the hunt needs them; the ref sees them in the judging queue),
but the shared gallery, zip download and old photo list are locked until the crawl is unlocked (_gallery_locked).
"""
import json
import os
import re
import shutil
import subprocess
import threading
import uuid
import zipfile
from datetime import datetime

from flask import Blueprint, Response, jsonify, request, session, stream_with_context
from PIL import Image, ImageOps

from .SQL_manager import _run

try:
  from pillow_heif import register_heif_opener
  register_heif_opener()
except Exception:  # HEIC support is optional
  pass

media = Blueprint('media', __name__)

UPLOAD_FOLDER = '/app/static/uploads'
THUMB_FOLDER = os.path.join(UPLOAD_FOLDER, 'thumbs')
INCOMING = os.path.join(UPLOAD_FOLDER, '.incoming')
PHOTO_MAX = 2560
PHOTO_QUALITY = 82
THUMB_MAX = 480
MAX_CHUNK = 20 * 1024 * 1024
MAX_CHUNKS = 200
MAX_PHOTO_BYTES = 60 * 1024 * 1024
MAX_VIDEO_BYTES = 1500 * 1024 * 1024
PHOTO_EXT = {'.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp', '.gif'}
VIDEO_EXT = {'.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.3gp'}
UUID_RE = re.compile(r'^[0-9a-fA-F-]{8,64}$')


def _can_view(event_id):
  from .routes import can_view_event
  return bool(event_id) and can_view_event(event_id)


def _can_manage(event_id):
  from .routes import can_manage_event
  return can_manage_event(event_id)


def _status_path(file_uuid):
  return os.path.join(INCOMING, file_uuid, 'status.json')


def _set_status(file_uuid, status, error=None):
  p = _status_path(file_uuid)
  os.makedirs(os.path.dirname(p), exist_ok=True)
  tmp = p + '.tmp'
  with open(tmp, 'w') as f:
    json.dump({'status': status, 'error': error}, f)
  os.replace(tmp, p)


def _exif_info(img):
  """(taken_at 'YYYY-MM-DD HH:MM:SS' or None, lat or None, lng or None) from a Pillow image."""
  taken = lat = lng = None
  try:
    exif = img.getexif()
    ifd = exif.get_ifd(0x8769) if exif else {}
    raw = (ifd or {}).get(36867) or (ifd or {}).get(36868) or exif.get(306)
    if raw:
      taken = datetime.strptime(str(raw).strip()[:19], '%Y:%m:%d %H:%M:%S').strftime('%Y-%m-%d %H:%M:%S')
  except Exception:
    taken = None
  try:
    gps = img.getexif().get_ifd(0x8825)
    if gps and 2 in gps and 4 in gps:
      def deg(v):
        return float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
      lat = deg(gps[2]) * (-1 if gps.get(1) == 'S' else 1)
      lng = deg(gps[4]) * (-1 if gps.get(3) == 'W' else 1)
  except Exception:
    lat = lng = None
  return taken, lat, lng


def _thumb_from_image(img, out_path):
  t = img.copy()
  t.thumbnail((THUMB_MAX, THUMB_MAX))
  os.makedirs(THUMB_FOLDER, exist_ok=True)
  tmp = out_path + '.tmp'
  t.save(tmp, 'JPEG', quality=72, optimize=True)
  os.replace(tmp, out_path)


def process_photo(src_path, name):
  """Write the light copy + thumbnail. Returns (taken_at, lat, lng)."""
  with Image.open(src_path) as im:
    taken, lat, lng = _exif_info(im)
    img = ImageOps.exif_transpose(im)
    img = img.convert('RGB')
    img.thumbnail((PHOTO_MAX, PHOTO_MAX), Image.LANCZOS)
    out = os.path.join(UPLOAD_FOLDER, f'{name}.jpg')
    tmp = out + '.tmp'
    img.save(tmp, 'JPEG', quality=PHOTO_QUALITY, optimize=True, progressive=True)  # no exif= -> metadata stripped
    os.replace(tmp, out)
    _thumb_from_image(img, os.path.join(THUMB_FOLDER, f'{name}.jpg'))
  return taken, lat, lng


def process_video(src_path, name):
  out = os.path.join(UPLOAD_FOLDER, f'{name}.mp4')
  tmp = out + '.tmp.mp4'
  subprocess.run([
    'ffmpeg', '-y', '-i', src_path,
    '-vf', "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-map_metadata', '-1', tmp,
  ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=3600)
  os.replace(tmp, out)
  thumb = os.path.join(THUMB_FOLDER, f'{name}.jpg')
  os.makedirs(THUMB_FOLDER, exist_ok=True)
  for seek in ('1', '0'):
    subprocess.run(['ffmpeg', '-y', '-ss', seek, '-i', out, '-frames:v', '1',
                    '-vf', f"scale='min({THUMB_MAX},iw)':-2", '-q:v', '5', '-f', 'mjpeg', thumb + '.tmp'],
                   capture_output=True, timeout=120)
    if os.path.exists(thumb + '.tmp') and os.path.getsize(thumb + '.tmp') > 0:
      os.replace(thumb + '.tmp', thumb)
      break
  return None, None, None


def _finish(file_uuid, src_path, ext, user_id, event_id, meta):
  """Runs in a thread after the last chunk: convert, save the Photo row, mark done."""
  name = str(uuid.uuid4())
  try:
    if ext in VIDEO_EXT:
      taken, lat, lng = process_video(src_path, name)
      rel = f'static/uploads/{name}.mp4'
    else:
      taken, lat, lng = process_photo(src_path, name)
      rel = f'static/uploads/{name}.jpg'
    taken = taken or meta.get('time_taken') or datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    lat = lat if lat is not None else meta.get('latitude')
    lng = lng if lng is not None else meta.get('longitude')
    _run("INSERT INTO Photo (id, user_id, event_id, time_taken, latitude, longitude) VALUES (%s,%s,%s,%s,%s,%s)",
         [rel, user_id, event_id, taken, lat, lng])
    if meta.get('hunt_mission_id'):
      try:
        from .hunt import submit_photo
        submit_photo(event_id, meta['hunt_mission_id'], user_id, rel)
      except Exception as e:
        print(f"media: hunt submission failed: {e}")
    _set_status(file_uuid, 'done')
  except Exception as e:
    print(f"media: processing {file_uuid} failed: {e}")
    _set_status(file_uuid, 'error', "Couldn't process that file")
  finally:
    try:
      os.remove(src_path)
    except OSError:
      pass
    for f in os.listdir(os.path.join(INCOMING, file_uuid)) if os.path.isdir(os.path.join(INCOMING, file_uuid)) else []:
      if f.endswith('.part'):
        try:
          os.remove(os.path.join(INCOMING, file_uuid, f))
        except OSError:
          pass


def _mission_photo(event_id, f):
  """A photo (not a video) for one of this crawl's photo missions: allowed on every plan."""
  mid = f.get('hunt_mission_id')
  ext = os.path.splitext(f.get('name', ''))[1].lower()
  return bool(mid and ext in PHOTO_EXT and
              _run("SELECT 1 FROM HuntMission WHERE id = %s AND event_id = %s AND kind = 'photo'", [mid, event_id]))


def _gallery_locked(event_id):
  """None if this crawl's plan includes the photo gallery, else the 402 upgrade response."""
  from .plans import media_blocked
  return media_blocked(event_id)


def _float_or_none(v):
  try:
    return float(v) if v not in (None, '', 'null') else None
  except (TypeError, ValueError):
    return None


@media.route('/api/media/upload-chunk', methods=['POST'])
def upload_chunk():
  if 'user_id' not in session:
    return jsonify({"status": "failed", "received": "Not logged in"}), 401
  f = request.form
  event_id = f.get('event_id', '')
  file_uuid = f.get('file_uuid', '')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  from .plans import media_blocked
  blocked = media_blocked(event_id)
  if blocked and not _mission_photo(event_id, f):
    return blocked
  if not UUID_RE.match(file_uuid):
    return jsonify({"status": "failed", "received": "Bad upload id"}), 400
  try:
    idx, total, size = int(f.get('chunk_index', -1)), int(f.get('total_chunks', 0)), int(f.get('size', 0))
  except ValueError:
    return jsonify({"status": "failed", "received": "Bad chunk"}), 400
  ext = os.path.splitext(f.get('name', ''))[1].lower()
  if ext not in PHOTO_EXT | VIDEO_EXT:
    return jsonify({"status": "failed", "received": "Only photos and videos"}), 400
  limit = MAX_VIDEO_BYTES if ext in VIDEO_EXT else MAX_PHOTO_BYTES
  if not (0 <= idx < total <= MAX_CHUNKS) or size <= 0 or size > limit:
    return jsonify({"status": "failed", "received": "File too big" if size > limit else "Bad chunk"}), 400
  chunk = request.files.get('chunk')
  if not chunk:
    return jsonify({"status": "failed", "received": "No data"}), 400

  folder = os.path.join(INCOMING, file_uuid)
  os.makedirs(folder, exist_ok=True)
  part = os.path.join(folder, f'{idx:05d}.part')
  chunk.save(part + '.tmp')
  if os.path.getsize(part + '.tmp') > MAX_CHUNK:
    os.remove(part + '.tmp')
    return jsonify({"status": "failed", "received": "Chunk too big"}), 400
  os.replace(part + '.tmp', part)

  parts = sorted(p for p in os.listdir(folder) if p.endswith('.part'))
  if len(parts) < total:
    return jsonify({"status": "success", "received": {"stored": idx}})
  # Last chunk: exactly one request assembles (O_EXCL lock), the rest just say "processing"
  try:
    fd = os.open(os.path.join(folder, 'assembling'), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    os.close(fd)
  except FileExistsError:
    return jsonify({"status": "success", "received": {"processing": True}})
  src = os.path.join(folder, 'source' + ext)
  with open(src, 'wb') as out:
    for p in parts[:total]:
      with open(os.path.join(folder, p), 'rb') as inp:
        shutil.copyfileobj(inp, out, 1024 * 1024)
  if os.path.getsize(src) > limit:
    os.remove(src)
    _set_status(file_uuid, 'error', 'File too big')
    return jsonify({"status": "failed", "received": "File too big"}), 400
  _set_status(file_uuid, 'processing')
  meta = {'hunt_mission_id': f.get('hunt_mission_id') or None, 'time_taken': f.get('time_taken') or None,
          'latitude': _float_or_none(f.get('latitude')), 'longitude': _float_or_none(f.get('longitude'))}
  threading.Thread(target=_finish, args=(file_uuid, src, ext, session['user_id'], event_id, meta), daemon=True).start()
  return jsonify({"status": "success", "received": {"processing": True}})


@media.route('/api/media/status')
def upload_status():
  if 'user_id' not in session:
    return jsonify({"status": "failed", "received": "Not logged in"}), 401
  file_uuid = request.args.get('file_uuid', '')
  if not UUID_RE.match(file_uuid):
    return jsonify({"status": "failed", "received": "Bad upload id"}), 400
  try:
    with open(_status_path(file_uuid)) as fh:
      st = json.load(fh)
  except (OSError, ValueError):
    st = {'status': 'uploading'}
  if st.get('status') in ('done', 'error'):
    shutil.rmtree(os.path.join(INCOMING, file_uuid), ignore_errors=True)
  return jsonify({"status": "success", "received": st})


def _items(event_id):
  rows = _run(
    "SELECT p.id, p.user_id, p.time_taken, u.name AS uploader FROM Photo p LEFT JOIN User u ON u.id = p.user_id "
    "WHERE p.event_id = %s ORDER BY p.time_taken IS NULL, p.time_taken, p.id", [event_id]) or []
  out = []
  for r in rows:
    path = r['id']
    stem = os.path.splitext(os.path.basename(path))[0]
    out.append({
      'id': path,
      'kind': 'video' if path.lower().endswith('.mp4') else 'photo',
      'url': '/' + path.lstrip('/'),
      'thumb': f'/static/uploads/thumbs/{stem}.jpg',
      'time': r['time_taken'].isoformat() if hasattr(r['time_taken'], 'isoformat') else r['time_taken'],
      'by': r['uploader'] or '?',
      'mine': r['user_id'] == session.get('user_id'),
    })
  return out


@media.route('/api/media/list', methods=['POST'])
def list_media():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if 'user_id' not in session:
    return jsonify({"status": "failed", "received": "Not logged in"}), 401
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  rows = _run("SELECT name FROM Event WHERE id = %s", [event_id]) or [{'name': ''}]
  if _gallery_locked(event_id):  # free crawl: only say how many hunt photos are waiting behind the unlock
    n = (_run("SELECT COUNT(*) AS n FROM Photo WHERE event_id = %s", [event_id]) or [{'n': 0}])[0]['n']
    return jsonify({"status": "success", "received": {
      "items": [], "locked": True, "locked_count": int(n), "event_name": rows[0]['name'], "can_manage": bool(_can_manage(event_id))}})
  return jsonify({"status": "success", "received": {
    "items": _items(event_id), "event_name": rows[0]['name'], "can_manage": bool(_can_manage(event_id))}})


@media.route('/api/media/delete', methods=['POST'])
def delete_media():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  ids = [str(i) for i in (data.get('ids') or [])][:500]
  if 'user_id' not in session or not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  manager = _can_manage(event_id)
  deleted = 0
  for pid in ids:
    rows = _run("SELECT id, user_id FROM Photo WHERE id = %s AND event_id = %s", [pid, event_id])
    if not rows or not (manager or rows[0]['user_id'] == session['user_id']):
      continue
    _run("DELETE FROM Photo WHERE id = %s", [pid])
    stem = os.path.splitext(os.path.basename(pid))[0]
    for p in (os.path.join(UPLOAD_FOLDER, os.path.basename(pid)), os.path.join(THUMB_FOLDER, f'{stem}.jpg')):
      try:
        os.remove(p)
      except OSError:
        pass
    deleted += 1
  return jsonify({"status": "success", "received": {"deleted": deleted}})


def _safe_name(s):
  return re.sub(r'[^A-Za-z0-9]+', '-', s or 'crawl').strip('-')[:40] or 'crawl'


class _Sink:
  """A write-only file object zipfile can stream into; we hand out what it wrote so far."""
  def __init__(self):
    self.buf = []
    self.pos = 0

  def write(self, b):
    self.buf.append(bytes(b))
    self.pos += len(b)
    return len(b)

  def tell(self):
    return self.pos

  def flush(self):
    pass

  def take(self):
    out = b''.join(self.buf)
    self.buf = []
    return out


@media.route('/api/media/zip', methods=['POST'])
def zip_media():
  """Form POST (so the browser downloads it natively): event_id, ids = JSON list (empty = everything)."""
  if 'user_id' not in session:
    return jsonify({"status": "failed", "received": "Not logged in"}), 401
  event_id = request.form.get('event_id') or (request.get_json(silent=True) or {}).get('event_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  locked = _gallery_locked(event_id)
  if locked:
    return locked
  try:
    wanted = set(json.loads(request.form.get('ids') or '[]'))
  except ValueError:
    wanted = set()
  items = [i for i in _items(event_id) if not wanted or i['id'] in wanted]
  ev = (_run("SELECT name FROM Event WHERE id = %s", [event_id]) or [{'name': 'crawl'}])[0]['name']
  base = _safe_name(ev)

  def gen():
    sink = _Sink()
    with zipfile.ZipFile(sink, 'w', zipfile.ZIP_STORED, allowZip64=True) as zf:
      for n, it in enumerate(items, 1):
        path = os.path.join(UPLOAD_FOLDER, os.path.basename(it['id']))
        if not os.path.exists(path):
          continue
        ext = os.path.splitext(path)[1]
        with open(path, 'rb') as src, zf.open(f'{base}-{n:03d}{ext}', 'w', force_zip64=True) as dst:
          while True:
            block = src.read(1024 * 1024)
            if not block:
              break
            dst.write(block)
            yield sink.take()
        yield sink.take()
    yield sink.take()

  headers = {'Content-Disposition': f'attachment; filename="{base}-photos.zip"', 'Cache-Control': 'no-store',
             'X-Accel-Buffering': 'no'}  # nginx: stream it, don't buffer
  return Response(stream_with_context(gen()), mimetype='application/zip', headers=headers)
