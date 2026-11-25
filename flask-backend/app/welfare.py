"""Welfare kit: what Students' Unions ask societies for, and what keeps a big night safe.

- Plan details (date, start, meeting point, finish, welfare contact, notes) in Event.plan_info (JSON).
- /api/welfare/plan-doc: everything for the printable event plan / risk-assessment page (/plan/:id).
- Headcount: who's checked in at each pub (players tap "I'm here", or the ref ticks them).
- "I'm heading home" and "I got home safe", so the ref knows who left and that they made it.
Schema: migrations/0013_welfare.sql. Feature switch 'welfare' (on by default).
"""
import json

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run

welfare = Blueprint('welfare', __name__)

PLAN_FIELDS = ('date', 'start_time', 'meeting_point', 'finish_time', 'welfare_name', 'welfare_phone', 'notes')


def _can_view(event_id):
  from .routes import can_view_event
  return bool(event_id) and 'user_id' in session and can_view_event(event_id)


def _can_manage(event_id):
  from .routes import can_manage_event
  return can_manage_event(event_id)


def _plan(event_id):
  rows = _run("SELECT plan_info FROM Event WHERE id = %s", [event_id]) or [{}]
  try:
    info = json.loads(rows[0].get('plan_info') or '{}')
  except ValueError:
    info = {}
  return {k: str(info.get(k) or '') for k in PLAN_FIELDS}


@welfare.route('/api/welfare/plan', methods=['POST'])
def plan():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  if isinstance(data.get('plan'), dict):
    if not _can_manage(event_id):
      return jsonify({"status": "failed", "received": "Only the organiser can change the plan"}), 403
    cur = _plan(event_id)
    for k in PLAN_FIELDS:
      if k in data['plan']:
        cur[k] = ' '.join(str(data['plan'][k] or '').split())[:300 if k == 'notes' else 80]
    _run("UPDATE Event SET plan_info = %s WHERE id = %s", [json.dumps(cur), event_id])
  info = _plan(event_id)
  if not _can_manage(event_id):  # players only need who to call
    info = {'welfare_name': info['welfare_name'], 'welfare_phone': info['welfare_phone']}
  return jsonify({"status": "success", "received": info})


@welfare.route('/api/welfare/plan-doc', methods=['POST'])
def plan_doc():
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  ev = (_run("SELECT e.id, e.name, e.created_at, e.max_players, u.name AS organiser FROM Event e "
             "LEFT JOIN User u ON u.id = e.owner_user_id WHERE e.id = %s", [event_id]) or [{}])[0]
  refs = _run("SELECT u.name FROM EventRef r JOIN User u ON u.id = r.user_id WHERE r.event_id = %s", [event_id]) or []
  pubs = _run("SELECT p.id, p.name, p.order_index FROM Pub p WHERE p.eventID = %s ORDER BY p.order_index", [event_id]) or []
  rules = _run("SELECT r.name, r.description, r.pubID FROM Rule r WHERE r.event_id = %s OR r.pubID IN "
               "(SELECT id FROM Pub WHERE eventID = %s)", [event_id, event_id]) or []
  teams = _run("SELECT t.name, COUNT(p.userID) AS n FROM Team t LEFT JOIN Participant p ON p.teamID = t.id "
               "WHERE t.eventID = %s GROUP BY t.id, t.name ORDER BY t.created_at", [event_id]) or []
  players = (_run("SELECT COUNT(*) AS n FROM Participant WHERE eventID = %s", [event_id]) or [{'n': 0}])[0]['n']
  from .plans import society_name
  from .setup_wizard import get_features
  return jsonify({"status": "success", "received": {
    "event": {"name": ev.get('name'), "organiser": ev.get('organiser'), "society_name": society_name(event_id),
              "created": ev['created_at'].isoformat() if ev.get('created_at') else None},
    "plan": _plan(event_id),
    "headcount": get_features(event_id).get('headcount', True),
    "refs": [r['name'] for r in refs],
    "pubs": [{"n": i + 1, "name": p['name'],
              "rules": [{"name": r['name'], "description": r['description']} for r in rules if r['pubID'] == p['id']]}
             for i, p in enumerate(pubs)],
    "general_rules": [{"name": r['name'], "description": r['description']} for r in rules if not r['pubID']],
    "teams": [{"name": t['name'], "players": int(t['n'])} for t in teams],
    "players": int(players),
  }})


def _headcount(event_id, pub_id):
  people = _run(
    "SELECT p.userID AS user_id, u.name, t.name AS team, t.colour, p.left_at, p.home_safe_at, "
    "(c.user_id IS NOT NULL) AS here, c.at AS here_at FROM Participant p JOIN User u ON u.id = p.userID "
    "LEFT JOIN Team t ON t.id = p.teamID LEFT JOIN Checkin c ON c.pub_id = %s AND c.user_id = p.userID "
    "WHERE p.eventID = %s ORDER BY u.name", [pub_id, event_id]) or []
  out = []
  for r in people:
    out.append({'user_id': r['user_id'], 'name': r['name'], 'team': r['team'], 'colour': r['colour'], 'here': bool(r['here']),
                'left': r['left_at'] is not None, 'home_safe': r['home_safe_at'] is not None})
  return out


def _current_pub(event_id, pub_id=None):
  if pub_id and _run("SELECT 1 FROM Pub WHERE id = %s AND eventID = %s", [pub_id, event_id]):
    return pub_id
  ev = (_run("SELECT current_pub_id FROM Event WHERE id = %s", [event_id]) or [{}])[0]
  if ev.get('current_pub_id'):
    return ev['current_pub_id']
  first = _run("SELECT id FROM Pub WHERE eventID = %s ORDER BY order_index LIMIT 1", [event_id])
  return first[0]['id'] if first else None


@welfare.route('/api/welfare/headcount', methods=['POST'])
def headcount():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  pub_id = _current_pub(event_id, data.get('pub_id'))
  people = _headcount(event_id, pub_id) if pub_id else []
  me = next((p for p in people if p['user_id'] == session.get('user_id')), None)
  if not _can_manage(event_id):
    return jsonify({"status": "success", "received": {"pub_id": pub_id, "me": me}})
  return jsonify({"status": "success", "received": {
    "pub_id": pub_id, "people": people, "here": sum(1 for p in people if p['here']),
    "still_out": sum(1 for p in people if not p['left']), "me": me}})


@welfare.route('/api/welfare/check', methods=['POST'])
def check():
  """{event_id, pub_id?, user_id?, here: bool}. Players check themselves in; refs anyone."""
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  user_id = data.get('user_id') or session.get('user_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  if user_id != session.get('user_id') and not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Only the ref can check others in"}), 403
  from .setup_wizard import get_features
  if not get_features(event_id).get('headcount', True):
    return jsonify({"status": "failed", "received": "Headcount is switched off for this crawl"}), 400
  pub_id = _current_pub(event_id, data.get('pub_id'))
  if not pub_id:
    return jsonify({"status": "failed", "received": "No pubs yet"}), 400
  if data.get('here', True):
    _run("INSERT IGNORE INTO Checkin (event_id, pub_id, user_id, checked_by) VALUES (%s,%s,%s,%s)",
         [event_id, pub_id, user_id, session['user_id']])
    _run("UPDATE Participant SET left_at = NULL, home_safe_at = NULL WHERE eventID = %s AND userID = %s", [event_id, user_id])
  else:
    _run("DELETE FROM Checkin WHERE pub_id = %s AND user_id = %s", [pub_id, user_id])
  return jsonify({"status": "success", "received": {"pub_id": pub_id}})


@welfare.route('/api/welfare/leaving', methods=['POST'])
def leaving():
  """{event_id, state: 'heading_home' | 'home_safe' | 'back'} for yourself (refs may pass user_id)."""
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  user_id = data.get('user_id') or session.get('user_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  if user_id != session.get('user_id') and not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  state = data.get('state')
  if state == 'heading_home':
    _run("UPDATE Participant SET left_at = NOW(), home_safe_at = NULL WHERE eventID = %s AND userID = %s", [event_id, user_id])
  elif state == 'home_safe':
    _run("UPDATE Participant SET left_at = COALESCE(left_at, NOW()), home_safe_at = NOW() WHERE eventID = %s AND userID = %s",
         [event_id, user_id])
  elif state == 'back':
    _run("UPDATE Participant SET left_at = NULL, home_safe_at = NULL WHERE eventID = %s AND userID = %s", [event_id, user_id])
  else:
    return jsonify({"status": "failed", "received": "Unknown state"}), 400
  return jsonify({"status": "success", "received": {"state": state}})
