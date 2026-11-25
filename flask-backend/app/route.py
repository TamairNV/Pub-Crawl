"""Route maker: pubs on a map (Apple Maps / MapKit JS), walking times between them, shortest-walk ordering,
optional planned times, and "Directions to the next pub" for players.

- GET /api/mapkit-token: a short-lived MapKit JS token signed with the Apple key (MAPKIT_TEAM_ID, MAPKIT_KEY_ID,
  MAPKIT_PRIVATE_KEY from the keys vault), only valid on our own sites. 503 until the key is set; the app then
  works without the map.
- Walking times come from Apple's walking directions (worked out in the organiser's browser and saved here);
  until then, or without the key, an estimate from straight-line distance x 1.3 at 80 m a minute.
- Nobody's location is tracked. "Near me" uses the organiser's position once, in their own browser.
Schema: migrations/0014_route.sql.
"""
import math
import os
import time
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run, get_next_location_index_sql
from .organisers import event_manager_required

route = Blueprint('route', __name__)

DEFAULT_STAY = 45
WALK_M_PER_MIN = 80
DETOUR = 1.3
ALLOWED_ORIGINS = ('https://pub-crawler.uk', 'https://www.pub-crawler.uk', 'https://app.pub-crawler.uk', 'https://staging.pub-crawler.uk',
                   'https://crawl.tamairnv.co.uk', 'http://127.0.0.1:8109', 'http://localhost:4200')


@route.route('/api/mapkit-token')
def mapkit_token():
  if 'user_id' not in session:
    return jsonify({"status": "failed", "received": "Not logged in"}), 401
  team, kid = os.getenv('MAPKIT_TEAM_ID', '').strip(), os.getenv('MAPKIT_KEY_ID', '').strip()
  key = os.getenv('MAPKIT_PRIVATE_KEY', '').strip().replace('\\n', '\n')
  if not (team and kid and key):
    return jsonify({"status": "failed", "received": "Maps not set up yet"}), 503
  import jwt  # PyJWT[crypto]
  origin = request.headers.get('Origin') or (request.headers.get('X-Forwarded-Proto', 'https') + '://' + request.host)
  now = int(time.time())
  claims = {'iss': team, 'iat': now, 'exp': now + 1800}
  if origin in ALLOWED_ORIGINS:
    claims['origin'] = origin
  else:
    claims['origin'] = 'https://pub-crawler.uk'
  try:
    token = jwt.encode(claims, key, algorithm='ES256', headers={'kid': kid, 'typ': 'JWT'})
  except Exception as e:
    print(f"mapkit: could not sign a token: {e}")
    return jsonify({"status": "failed", "received": "Maps key problem"}), 503
  resp = jsonify({"status": "success", "received": {"token": token, "expires": now + 1800}})
  resp.headers['Cache-Control'] = 'no-store'
  return resp


def _metres(a, b):
  la1, lo1, la2, lo2 = map(math.radians, (float(a['latitude']), float(a['longitude']), float(b['latitude']), float(b['longitude'])))
  h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
  return 6371000 * 2 * math.asin(math.sqrt(h))


def _has(p):
  return p.get('latitude') is not None and p.get('longitude') is not None


def clear_legs(event_id):
  try:
    _run("UPDATE Pub SET walk_minutes = NULL, walk_metres = NULL WHERE eventID = %s", [event_id])
  except Exception:
    pass  # migration 0014 not run


def route_state(event_id):
  pubs = _run("SELECT id, name, order_index, latitude, longitude, address, walk_minutes, walk_metres, stay_minutes "
              "FROM Pub WHERE eventID = %s ORDER BY order_index", [event_id]) or []
  ev = (_run("SELECT current_pub_id, plan_info FROM Event WHERE id = %s", [event_id]) or [{}])[0]
  start = None
  try:
    import json
    info = json.loads(ev.get('plan_info') or '{}')
    if info.get('date') and info.get('start_time'):
      start = datetime.strptime(f"{info['date']} {info['start_time']}", '%Y-%m-%d %H:%M')
    elif info.get('start_time'):
      start = datetime.strptime(info['start_time'], '%H:%M')
  except (ValueError, TypeError):
    start = None
  out, t, total_m, total_min = [], start, 0, 0
  for i, p in enumerate(pubs):
    leg = None
    if i > 0:
      prev = pubs[i - 1]
      if p['walk_minutes'] is not None:
        leg = {'minutes': int(p['walk_minutes']), 'metres': int(p['walk_metres'] or 0), 'estimate': False}
      elif _has(p) and _has(prev):
        m = _metres(prev, p) * DETOUR
        leg = {'minutes': max(1, round(m / WALK_M_PER_MIN)), 'metres': int(m), 'estimate': True}
      if leg:
        total_m += leg['metres']; total_min += leg['minutes']
        if t:
          t += timedelta(minutes=leg['minutes'])
    stay = int(p['stay_minutes'] or DEFAULT_STAY)
    out.append({'id': p['id'], 'name': p['name'], 'n': i + 1,
                'lat': float(p['latitude']) if _has(p) else None, 'lng': float(p['longitude']) if _has(p) else None,
                'address': p['address'], 'walk': leg, 'stay': stay, 'stay_set': p['stay_minutes'] is not None,
                'arrive': t.strftime('%H:%M') if t else None})
    if t:
      t += timedelta(minutes=stay)
  return {'pubs': out, 'current_pub_id': ev.get('current_pub_id'), 'total_walk_metres': total_m,
          'total_walk_minutes': total_min, 'has_times': start is not None,
          'maps': bool(os.getenv('MAPKIT_TEAM_ID') and os.getenv('MAPKIT_KEY_ID') and os.getenv('MAPKIT_PRIVATE_KEY'))}


@route.route('/api/route', methods=['POST'])
def get_route():
  from .routes import can_view_event
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if 'user_id' not in session or not event_id or not can_view_event(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  try:
    return jsonify({"status": "success", "received": route_state(event_id)})
  except Exception as e:
    print(f"route: {e}")
    return jsonify({"status": "success", "received": {"pubs": [], "maps": False, "unavailable": True}})


def _coords(data):
  try:
    lat, lng = float(data.get('lat')), float(data.get('lng'))
  except (TypeError, ValueError):
    return None
  if not (-90 <= lat <= 90 and -180 <= lng <= 180):
    return None
  return lat, lng


@route.route('/api/route/add-pub', methods=['POST'])
@event_manager_required
def add_pub():
  """A pub picked on the map: name + coordinates (+ address), added at the end of the route."""
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  name = ' '.join(str(data.get('name') or '').split())[:120]
  c = _coords(data)
  if not name or not c:
    return jsonify({"status": "failed", "received": "Pick a pub on the map"}), 400
  count = (_run("SELECT COUNT(*) AS n FROM Pub WHERE eventID = %s", [event_id]) or [{'n': 0}])[0]['n']
  if int(count) >= 20:
    return jsonify({"status": "failed", "received": "20 pubs is the most a crawl can have"}), 400
  import uuid
  pid = str(uuid.uuid1())
  _run("INSERT INTO Pub (id, eventID, name, order_index, latitude, longitude, address) VALUES (%s,%s,%s,%s,%s,%s,%s)",
       [pid, event_id, name, get_next_location_index_sql(event_id), c[0], c[1], str(data.get('address') or '')[:255] or None])
  return jsonify({"status": "success", "received": {"id": pid}})


@route.route('/api/route/set-location', methods=['POST'])
@event_manager_required
def set_location():
  data = request.get_json(silent=True) or {}
  c = _coords(data)
  if not c:
    return jsonify({"status": "failed", "received": "Bad location"}), 400
  rows = _run("SELECT eventID FROM Pub WHERE id = %s", [data.get('pub_id')]) or []
  if not rows:
    return jsonify({"status": "failed", "received": "Pub not found"}), 404
  _run("UPDATE Pub SET latitude = %s, longitude = %s, address = %s WHERE id = %s",
       [c[0], c[1], str(data.get('address') or '')[:255] or None, data['pub_id']])
  clear_legs(rows[0]['eventID'])
  return jsonify({"status": "success", "received": True})


@route.route('/api/route/set-legs', methods=['POST'])
@event_manager_required
def set_legs():
  """Walking times from Apple's directions, worked out in the organiser's browser: [{pub_id, minutes, metres}]."""
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  for leg in (data.get('legs') or [])[:25]:
    try:
      mins, metres = max(0, min(600, int(leg.get('minutes')))), max(0, min(100000, int(leg.get('metres') or 0)))
    except (TypeError, ValueError):
      continue
    _run("UPDATE Pub SET walk_minutes = %s, walk_metres = %s WHERE id = %s AND eventID = %s",
         [mins, metres, leg.get('pub_id'), event_id])
  return jsonify({"status": "success", "received": True})


@route.route('/api/route/set-stay', methods=['POST'])
@event_manager_required
def set_stay():
  data = request.get_json(silent=True) or {}
  try:
    mins = int(data.get('minutes')) if data.get('minutes') not in (None, '') else None
  except (TypeError, ValueError):
    return jsonify({"status": "failed", "received": "Minutes, please"}), 400
  if mins is not None:
    mins = max(5, min(240, mins))
  _run("UPDATE Pub SET stay_minutes = %s WHERE id = %s", [mins, data.get('pub_id')])
  return jsonify({"status": "success", "received": mins})


@route.route('/api/route/shortest', methods=['POST'])
@event_manager_required
def shortest():
  """Re-order pubs for the shortest walk, keeping the first pub first (nearest next pub each time; pubs with
  no location stay at the end in their current order)."""
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  pubs = _run("SELECT id, latitude, longitude FROM Pub WHERE eventID = %s ORDER BY order_index", [event_id]) or []
  placed = [p for p in pubs if _has(p)]
  rest = [p for p in pubs if not _has(p)]
  if len(placed) < 3:
    return jsonify({"status": "failed", "received": "Add at least 3 pubs from the map first"}), 400
  order = [placed.pop(0)]
  while placed:
    nxt = min(placed, key=lambda p: _metres(order[-1], p))
    placed.remove(nxt); order.append(nxt)
  for i, p in enumerate(order + rest, 1):
    _run("UPDATE Pub SET order_index = %s WHERE id = %s", [i, p['id']])
  clear_legs(event_id)
  return jsonify({"status": "success", "received": [p['id'] for p in order + rest]})
