"""Maintenance jobs, run inside the backend container:

  python -m app.maintenance media            # dry run: what media retention would delete
  python -m app.maintenance media --apply    # delete it
  python -m app.maintenance guests           # dry run: guest accounts left behind by deleted crawls
  python -m app.maintenance guests --apply   # delete them (and their push addresses etc.)
  python -m app.maintenance usage --apply    # delete usage events older than 90 days (usage.py also prunes itself)

Media retention: photos/videos of a crawl are deleted MEDIA_RETENTION_DAYS (default 90) after the crawl's
last activity (latest of Event.updated_at and its newest Point). MEDIA_RETENTION_DAYS=0 turns it off.
Crawls with Event.keep_media = 1 are never touched.
"""
import os
import sys

from .SQL_manager import _run

UPLOAD_FOLDER = '/app/static/uploads'
THUMB_FOLDER = os.path.join(UPLOAD_FOLDER, 'thumbs')


def media_due(days):
  return _run(
    "SELECT e.id, e.name, GREATEST(COALESCE(e.updated_at, e.created_at), "
    "  COALESCE((SELECT MAX(pt.created_at) FROM Point pt WHERE pt.eventID = e.id), e.created_at)) AS last_activity, "
    "  (SELECT COUNT(*) FROM Photo ph WHERE ph.event_id = e.id) AS photos "
    "FROM Event e WHERE COALESCE(e.keep_media, 0) = 0 "
    "HAVING photos > 0 AND last_activity < NOW() - INTERVAL %s DAY", [days]) or []


def delete_media(event_id):
  rows = _run("SELECT id FROM Photo WHERE event_id = %s", [event_id]) or []
  freed = 0
  for r in rows:
    base = os.path.basename(r['id'] or '')
    for path in (os.path.join(UPLOAD_FOLDER, base), os.path.join(THUMB_FOLDER, os.path.splitext(base)[0] + '.jpg')):
      if base and os.path.isfile(path):
        freed += os.path.getsize(path)
        os.remove(path)
  _run("DELETE FROM Photo WHERE event_id = %s", [event_id])
  return len(rows), freed


def orphan_guests():
  return _run("SELECT u.id, u.name FROM User u WHERE u.role = 'guest' "
              "AND NOT EXISTS (SELECT 1 FROM Participant p WHERE p.userID = u.id)") or []


def guests_main(apply):
  rows = orphan_guests()
  if not apply:
    print(f"would delete {len(rows)} guest accounts that are in no crawl any more")
    return 0
  from .SQL_manager import get_db, delete_guests
  conn = get_db()
  try:
    with conn.cursor() as cur:
      n = 0
      for i in range(0, len(rows), 200):
        n += delete_guests(cur, [r['id'] for r in rows[i:i + 200]])
    conn.commit()
  finally:
    conn.close()
  print(f"deleted {n} guest accounts that were in no crawl")
  return 0


def main(argv):
  if len(argv) >= 2 and argv[1] == 'guests':
    return guests_main('--apply' in argv)
  if len(argv) >= 2 and argv[1] == 'usage':
    from .usage import prune, RETENTION_DAYS
    if '--apply' not in argv:
      print(f'would delete usage events older than {RETENTION_DAYS} days (add --apply)')
      return 0
    print(f'deleted {prune()} usage events older than {RETENTION_DAYS} days')
    return 0
  if len(argv) < 2 or argv[1] != 'media':
    print(__doc__)
    return 2
  days = int(os.getenv('MEDIA_RETENTION_DAYS', '90'))
  if days <= 0:
    print('media retention is off (MEDIA_RETENTION_DAYS=0)')
    return 0
  apply = '--apply' in argv
  due = media_due(days)
  if not due:
    print(f'nothing older than {days} days')
  for ev in due:
    if apply:
      n, freed = delete_media(ev['id'])
      print(f"deleted {n} media from '{ev['name']}' ({freed / 1e6:.1f} MB), last activity {ev['last_activity']}")
    else:
      print(f"would delete {ev['photos']} media from '{ev['name']}', last activity {ev['last_activity']}")
  return 0


if __name__ == '__main__':
  sys.exit(main(sys.argv))
