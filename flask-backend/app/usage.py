"""Usage insights (plan_cc8014ffb93bd71f): anonymous usage events, in-app feedback, OWNER-only insights.

POST /api/t              batch of usage events from the app (sendBeacon). Always 204; bad input is dropped.
POST /api/feedback       a rating and/or a short "what was hard?" text.
GET  /api/owner/insights funnels, struggle board, errors, speed, feedback (OWNER only).
GET  /api/owner/insights/crawl/<id>  one crawl's events in order, sessions anonymised (OWNER only).

Never stored: IP addresses, anything typed into the app, full user agents. The role on the crawl and the
staff flag are worked out here, not trusted from the phone. Events older than RETENTION_DAYS are pruned.
"""
import json
import random
import re
import threading
import time
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run
from .routes import owner_required
from .security import client_ip

usage = Blueprint('usage', __name__)

RETENTION_DAYS = 90
MAX_BATCH = 50
MAX_PROPS_BYTES = 1024
IP_LIMIT_PER_MIN = 600       # a whole pub on one wifi shares an IP: ~100 phones x a batch every 15 s, with headroom
FEEDBACK_LIMIT_PER_HOUR = 30

NAMES = {
  # automatic
  'screen_view', 'js_error', 'api_fail', 'api_slow', 'rage_tap', 'dead_tap', 'form_error', 'offline', 'back_online',
  'load_time',
  # organiser
  'landing_cta', 'try_opened', 'signup_done', 'wizard_step', 'crawl_created', 'invite_copied', 'qr_shown',
  'setup_section_opened', 'crawl_started', 'crawl_ended', 'recap_viewed', 'run_again',
  # player
  'join_opened', 'join_name_entered', 'join_team_picked', 'join_done', 'score_submitted', 'photo_uploaded', 'vote_cast',
  'welfare_tap',
  # ref
  'ref_opened', 'pub_advanced', 'score_entered', 'undo', 'mini_event_sent',
  # money
  'unlock_opened', 'checkout_started', 'checkout_returned', 'code_applied',
  # feedback widgets
  'rating_shown', 'feedback_opened',
}
FEEDBACK_KINDS = {'recap', 'setup', 'report'}
DEVICES = {'phone', 'tablet', 'desktop'}

FUNNELS = {
  'organiser': ['landing_cta', 'signup_done', 'crawl_created', 'invite_copied', 'crawl_started', 'crawl_ended', 'recap_viewed', 'run_again'],
  'join': ['join_opened', 'join_name_entered', 'join_team_picked', 'join_done'],
  'money': ['unlock_opened', 'checkout_started', 'checkout_returned'],
}

_SAFE = re.compile(r'[^A-Za-z0-9_:/.\- ]')

_hits = {}
_hits_lock = threading.Lock()


def _allow(key, limit, window):
  """In-memory sliding counter per gunicorn worker. Good enough to stop a flood; nothing is stored."""
  now = time.time()
  with _hits_lock:
    q = [t for t in _hits.get(key, []) if now - t < window]
    if len(q) >= limit:
      _hits[key] = q
      return False
    q.append(now)
    _hits[key] = q
    if len(_hits) > 5000:
      for k in [k for k, v in _hits.items() if not v or now - v[-1] > window]:
        _hits.pop(k, None)
  return True


def _clean(s, n):
  return _SAFE.sub('', str(s or ''))[:n]


def _props(p):
  if not isinstance(p, dict):
    return None
  out = {}
  for k, v in list(p.items())[:12]:
    k = _clean(k, 24)
    if not k:
      continue
    if isinstance(v, bool) or v is None:
      out[k] = v
    elif isinstance(v, (int, float)):
      out[k] = round(v, 2) if isinstance(v, float) else v
    else:
      out[k] = str(v)[:160]
  s = json.dumps(out, separators=(',', ':'))
  return s if len(s) <= MAX_PROPS_BYTES else None


_ID = re.compile(r'^[0-9A-Za-z-]{1,36}$')


def _id(v):
  """Event/user ids are CHAR(36) UUIDs (older rows may be short numeric strings)."""
  v = str(v or '')
  return v if _ID.match(v) else None


def _user_context():
  """(user_id, global_role, staff) for the logged-in user, from the DB."""
  uid = session.get('user_id')
  if not uid:
    return None, '', False
  rows = _run("SELECT role FROM User WHERE id = %s", [uid]) or []
  role = str(rows[0]['role'] or '').lower() if rows else ''
  return uid, role, role in ('admin', 'owner')


def _crawl_role(uid, global_role, event_id, cache):
  if event_id in cache:
    return cache[event_id]
  role = 'anon' if not uid else 'visitor'
  if uid and event_id:
    ev = _run("SELECT owner_user_id FROM Event WHERE id = %s", [event_id]) or []
    if ev and str(ev[0].get('owner_user_id')) == str(uid):
      role = 'organiser'
    elif _run("SELECT 1 FROM EventRef WHERE event_id = %s AND user_id = %s LIMIT 1", [event_id, uid]):
      role = 'ref'
    elif _run("SELECT 1 FROM Participant WHERE eventID = %s AND userID = %s LIMIT 1", [event_id, uid]):
      role = 'guest' if global_role == 'guest' else 'player'
  elif uid:
    role = 'guest' if global_role == 'guest' else 'user'
  cache[event_id] = role
  return role


def prune(days=RETENTION_DAYS):
  return _run("DELETE FROM UsageEvent WHERE ts < %s", [datetime.now() - timedelta(days=days)])


def _payload():
  data = request.get_json(silent=True, force=True)
  return data if isinstance(data, dict) else {}


@usage.route('/api/t', methods=['POST'])
def track():
  if not _allow('t:' + client_ip(), IP_LIMIT_PER_MIN, 60):
    return '', 204
  data = _payload()
  sid = _clean(data.get('sid'), 16)
  events = data.get('events')
  if len(sid) < 8 or not isinstance(events, list):
    return '', 204
  uid, global_role, staff = _user_context()
  staff = 1 if (staff or data.get('qa') is True) else 0
  device = data.get('device') if data.get('device') in DEVICES else ''
  ua = _clean(data.get('ua'), 16)
  build = _clean(data.get('build'), 16)
  now = datetime.now()
  roles = {}
  rows = []
  for e in events[:MAX_BATCH]:
    if not isinstance(e, dict) or e.get('n') not in NAMES:
      continue
    props = _props(e.get('p')) if e.get('p') is not None else None
    if e.get('p') is not None and props is None:
      continue
    try:
      ago = min(max(int(e.get('ago') or 0), 0), 86400000)
    except (TypeError, ValueError):
      ago = 0
    eid = _id(e.get('e'))
    rows.append([now - timedelta(milliseconds=ago), sid, uid, eid, _crawl_role(uid, global_role, eid, roles),
                 e['n'], _clean(e.get('r'), 80), props, device, ua, build, staff])
  if rows:
    ph = ','.join(['(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)'] * len(rows))
    _run("INSERT INTO UsageEvent (ts,sid,user_id,event_id,role,name,route,props,device,ua,build,staff) VALUES " + ph,
         [v for r in rows for v in r])
  if random.random() < 0.002:
    prune()
  return '', 204


@usage.route('/api/feedback', methods=['POST'])
def feedback():
  if not _allow('f:' + client_ip(), FEEDBACK_LIMIT_PER_HOUR, 3600):
    return jsonify({"status": "failed", "received": "Too many messages. Try again later."}), 429
  data = _payload()
  kind = data.get('kind')
  if kind not in FEEDBACK_KINDS:
    return jsonify({"status": "failed", "received": "Unknown feedback"}), 400
  rating = data.get('rating')
  rating = rating if rating in (1, 2, 3) else None
  text = str(data.get('text') or '').strip()[:500] or None
  if rating is None and text is None:
    return jsonify({"status": "failed", "received": "Pick a face or write something"}), 400
  uid, _, staff = _user_context()
  sid, eid = _clean(data.get('sid'), 16), _id(data.get('event_id'))
  if text and len(sid) >= 8:
    # The rating card saves the tap first, then the text: add the text to that same row, so ratings count once
    done = _run("UPDATE Feedback SET text = %s WHERE sid = %s AND kind = %s AND event_id <=> %s AND text IS NULL "
                "AND rating <=> %s AND ts > NOW() - INTERVAL 1 HOUR ORDER BY id DESC LIMIT 1", [text, sid, kind, eid, rating])
    if done:
      return jsonify({"status": "success"})
  _run("INSERT INTO Feedback (sid,user_id,event_id,kind,screen,rating,text,staff) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)",
       [sid, uid, eid, kind, _clean(data.get('screen'), 80), rating, text,
        1 if staff or data.get('qa') is True else 0])
  return jsonify({"status": "success"})


# ---------------------------------------------------------------- insights (OWNER)

def _window():
  try:
    days = min(max(int(request.args.get('days', 30)), 1), RETENTION_DAYS)
  except ValueError:
    days = 30
  where = "ts >= %s" + ("" if request.args.get('staff') == '1' else " AND staff = 0")
  return days, where, [datetime.now() - timedelta(days=days)]


def _pct(values, q):
  if not values:
    return None
  values = sorted(values)
  return values[min(len(values) - 1, int(q * len(values)))]


@usage.route('/api/owner/insights', methods=['GET'])
@owner_required
def insights():
  days, where, args = _window()
  actor = "COALESCE(CONCAT('u', user_id), sid)"

  counts = {}
  for r in _run(f"SELECT name, COUNT(DISTINCT {actor}) AS people, COUNT(*) AS n FROM UsageEvent WHERE {where} GROUP BY name", args) or []:
    counts[r['name']] = {'people': int(r['people']), 'n': int(r['n'])}
  # checkout_returned counts only paid returns in the money funnel
  paid = _run(f"SELECT COUNT(DISTINCT {actor}) AS people FROM UsageEvent WHERE {where} AND name = 'checkout_returned' "
              "AND props LIKE '%%\"paid\":true%%'", args) or [{}]
  funnels = {}
  for key, steps in FUNNELS.items():
    out = []
    for s in steps:
      people = counts.get(s, {}).get('people', 0)
      if key == 'money' and s == 'checkout_returned':
        people = int(paid[0].get('people') or 0)
      out.append({'step': s, 'people': people})
    funnels[key] = out
  wiz = _run(f"SELECT JSON_VALUE(props, '$.step') AS step, COUNT(DISTINCT {actor}) AS people FROM UsageEvent "
             f"WHERE {where} AND name = 'wizard_step' GROUP BY step ORDER BY step", args) or []

  struggle = _run(
    f"SELECT route, SUM(name = 'screen_view') AS views, SUM(name = 'rage_tap') AS rage, SUM(name = 'dead_tap') AS dead, "
    f"SUM(name = 'form_error') AS form, SUM(name IN ('api_fail', 'js_error')) AS errors FROM UsageEvent "
    f"WHERE {where} GROUP BY route HAVING rage + dead + form + errors > 0", args) or []
  for r in struggle:
    for k in ('views', 'rage', 'dead', 'form', 'errors'):
      r[k] = int(r[k] or 0)
    r['per100'] = round(100.0 * (r['rage'] + r['dead'] + r['form'] + r['errors']) / max(r['views'], 1), 1)
  struggle.sort(key=lambda r: (-r['per100'], -r['views']))
  elements = _run(
    f"SELECT route, name, JSON_VALUE(props, '$.el') AS el, COUNT(*) AS n FROM UsageEvent "
    f"WHERE {where} AND name IN ('rage_tap', 'dead_tap', 'form_error') GROUP BY route, name, el ORDER BY n DESC LIMIT 40", args) or []

  js = _run(f"SELECT JSON_VALUE(props, '$.msg') AS msg, route, COUNT(*) AS n, MAX(ts) AS last FROM UsageEvent "
            f"WHERE {where} AND name = 'js_error' GROUP BY msg, route ORDER BY n DESC LIMIT 20", args) or []
  api = _run(f"SELECT JSON_VALUE(props, '$.path') AS path, JSON_VALUE(props, '$.status') AS status, COUNT(*) AS n, MAX(ts) AS last "
             f"FROM UsageEvent WHERE {where} AND name IN ('api_fail', 'api_slow') GROUP BY path, status ORDER BY n DESC LIMIT 20", args) or []

  loads = _run(f"SELECT device, JSON_VALUE(props, '$.ready') AS ms FROM UsageEvent WHERE {where} AND name = 'load_time' "
               "ORDER BY ts DESC LIMIT 5000", args) or []
  speed = {}
  for dev in ('phone', 'tablet', 'desktop'):
    v = [float(r['ms']) for r in loads if r['device'] == dev and r['ms'] is not None]
    speed[dev] = {'n': len(v), 'median': _pct(v, .5), 'p90': _pct(v, .9)}

  screens = _run(f"SELECT JSON_VALUE(props, '$.prev') AS route, COUNT(*) AS n, "
                 f"ROUND(AVG(LEAST(CAST(JSON_VALUE(props, '$.prev_ms') AS UNSIGNED), 1800000)) / 1000) AS avg_s "
                 f"FROM UsageEvent WHERE {where} AND name = 'screen_view' AND JSON_VALUE(props, '$.prev') IS NOT NULL "
                 "GROUP BY route ORDER BY n DESC LIMIT 25", args) or []

  fwhere = where.replace('staff = 0', 'f.staff = 0').replace('ts >=', 'f.ts >=')
  ratings = _run(f"SELECT kind, COUNT(*) AS n, ROUND(AVG(rating), 2) AS avg, SUM(rating = 1) AS sad, SUM(rating = 2) AS meh, "
                 f"SUM(rating = 3) AS happy FROM Feedback f WHERE {fwhere} AND rating IS NOT NULL GROUP BY kind", args) or []
  comments = _run(f"SELECT f.ts, f.kind, f.screen, f.rating, f.text, f.event_id, e.name AS crawl FROM Feedback f "
                  f"LEFT JOIN Event e ON e.id = f.event_id WHERE {fwhere} AND f.text IS NOT NULL ORDER BY f.ts DESC LIMIT 50", args) or []

  crawls = _run(f"SELECT u.event_id AS id, e.name, COUNT(*) AS n, MAX(u.ts) AS last FROM UsageEvent u "
                f"JOIN Event e ON e.id = u.event_id WHERE {where.replace('ts >=', 'u.ts >=').replace('staff = 0', 'u.staff = 0')} "
                "GROUP BY u.event_id, e.name ORDER BY last DESC LIMIT 30", args) or []

  totals = _run(f"SELECT COUNT(*) AS events, COUNT(DISTINCT sid) AS sessions, COUNT(DISTINCT {actor}) AS people "
                f"FROM UsageEvent WHERE {where}", args) or [{}]
  return jsonify({
    'days': days, 'totals': totals[0], 'funnels': funnels, 'wizard': wiz, 'struggle': struggle[:25], 'elements': elements,
    'js_errors': js, 'api': api, 'speed': speed, 'screens': screens, 'ratings': ratings, 'comments': comments,
    'crawls': crawls, 'counts': counts,
  })


@usage.route('/api/owner/insights/crawl/<event_id>', methods=['GET'])
@owner_required
def crawl_timeline(event_id):
  if not _id(event_id):
    return jsonify({'crawl': None, 'events': [], 'people': 0})
  rows = _run("SELECT ts, sid, role, name, route, props, device FROM UsageEvent WHERE event_id = %s "
              "ORDER BY ts LIMIT 3000", [event_id]) or []
  names = {}
  out = []
  for r in rows:
    if r['sid'] not in names:
      n = len(names)
      names[r['sid']] = (chr(65 + n % 26) + (str(n // 26) if n >= 26 else ''))
    out.append({'ts': r['ts'].strftime('%Y-%m-%d %H:%M:%S'), 'who': names[r['sid']], 'role': r['role'], 'name': r['name'],
                'route': r['route'], 'props': json.loads(r['props']) if r['props'] else None, 'device': r['device']})
  ev = _run("SELECT name FROM Event WHERE id = %s", [event_id]) or [{}]
  return jsonify({'crawl': ev[0].get('name'), 'events': out, 'people': len(names)})
