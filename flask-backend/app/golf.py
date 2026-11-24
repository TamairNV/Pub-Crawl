"""Pub golf: an optional way to score a crawl (feature switch 'pub_golf', off by default).

Each pub is a hole with a par (pint 4, wine/cocktail 3, shot 1, or any number). A player's strokes at a pub are
the sips it took plus penalties. Lowest total against par wins. Teams are ranked by their players' average
against par, so a team of 3 isn't punished against a team of 5. The ref can set anyone's score; players can set
their own. Normal points carry on alongside it.
Schema: migrations/0012_pub_golf.sql.
"""
from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run

golf = Blueprint('golf', __name__)

DRINK_PARS = {'shot': 1, 'cocktail': 3, 'wine': 3, 'spirit & mixer': 3, 'pint': 4, 'half': 2, 'soft drink': 3}
MAX_PAR = 15


def _can_view(event_id):
  from .routes import can_view_event
  return bool(event_id) and 'user_id' in session and can_view_event(event_id)


def _can_manage(event_id):
  from .routes import can_manage_event
  return can_manage_event(event_id)


def golf_state(event_id):
  pubs = _run("SELECT id, name, order_index, par, par_drink FROM Pub WHERE eventID = %s ORDER BY order_index", [event_id]) or []
  ev = (_run("SELECT current_pub_id FROM Event WHERE id = %s", [event_id]) or [{}])[0]
  players = _run(
    "SELECT p.userID AS user_id, u.name, p.teamID AS team_id, t.name AS team, t.colour FROM Participant p "
    "JOIN User u ON u.id = p.userID LEFT JOIN Team t ON t.id = p.teamID WHERE p.eventID = %s", [event_id]) or []
  rows = _run("SELECT pub_id, user_id, strokes, penalties FROM GolfScore WHERE event_id = %s", [event_id]) or []
  par = {p['id']: int(p['par']) if p['par'] is not None else 4 for p in pubs}
  scores = {}
  for r in rows:
    scores.setdefault(r['user_id'], {})[r['pub_id']] = {'strokes': int(r['strokes']), 'penalties': int(r['penalties'])}

  board = []
  for pl in players:
    mine = scores.get(pl['user_id'], {})
    holes = [pid for pid, s in mine.items() if pid in par and (s['strokes'] or s['penalties'])]
    total = sum(mine[pid]['strokes'] + mine[pid]['penalties'] for pid in holes)
    vs = total - sum(par[pid] for pid in holes)
    board.append({'user_id': pl['user_id'], 'name': pl['name'], 'team': pl['team'], 'team_id': pl['team_id'],
                  'colour': pl['colour'], 'holes': len(holes), 'strokes': total, 'vs_par': vs})
  board.sort(key=lambda b: (b['holes'] == 0, b['vs_par'], -b['holes'], b['name'].lower()))

  teams = {}
  for b in board:
    if not b['team_id'] or not b['holes']:
      continue
    t = teams.setdefault(b['team_id'], {'team_id': b['team_id'], 'team': b['team'], 'colour': b['colour'], 'sum': 0, 'n': 0})
    t['sum'] += b['vs_par']; t['n'] += 1
  team_board = sorted(({**t, 'avg_vs_par': round(t['sum'] / t['n'], 1)} for t in teams.values()), key=lambda t: t['avg_vs_par'])
  for t in team_board:
    t.pop('sum'); t.pop('n')

  return {
    'pubs': [{'id': p['id'], 'name': p['name'], 'order': p['order_index'], 'par': par[p['id']], 'drink': p['par_drink']} for p in pubs],
    'current_pub_id': ev.get('current_pub_id'),
    'scores': scores, 'players': board, 'teams': team_board,
    'me': session.get('user_id'), 'can_manage': bool(_can_manage(event_id)), 'drinks': DRINK_PARS,
  }


@golf.route('/api/golf/state', methods=['POST'])
def state():
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  return jsonify({"status": "success", "received": golf_state(event_id)})


@golf.route('/api/golf/set-par', methods=['POST'])
def set_par():
  data = request.get_json(silent=True) or {}
  rows = _run("SELECT eventID FROM Pub WHERE id = %s", [data.get('pub_id')]) if data.get('pub_id') else None
  if not rows or 'user_id' not in session or not _can_manage(rows[0]['eventID']):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  drink = str(data.get('drink') or '').strip().lower()[:30] or None
  try:
    par = int(data.get('par')) if data.get('par') not in (None, '') else DRINK_PARS.get(drink or '', 4)
  except (TypeError, ValueError):
    return jsonify({"status": "failed", "received": "Par must be a number"}), 400
  par = max(1, min(MAX_PAR, par))
  _run("UPDATE Pub SET par = %s, par_drink = %s WHERE id = %s", [par, drink, data['pub_id']])
  return jsonify({"status": "success", "received": {"par": par, "drink": drink}})


@golf.route('/api/golf/score', methods=['POST'])
def set_score():
  """Set (not add) strokes and penalties for one player at one pub. Players may only set their own."""
  data = request.get_json(silent=True) or {}
  event_id, pub_id, user_id = data.get('event_id'), data.get('pub_id'), data.get('user_id') or session.get('user_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  if user_id != session.get('user_id') and not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Only the ref can score other players"}), 403
  if not _run("SELECT 1 FROM Pub WHERE id = %s AND eventID = %s", [pub_id, event_id]):
    return jsonify({"status": "failed", "received": "Pub not found"}), 404
  if not _run("SELECT 1 FROM Participant WHERE eventID = %s AND userID = %s", [event_id, user_id]):
    return jsonify({"status": "failed", "received": "Not in this crawl"}), 404
  try:
    strokes = max(0, min(50, int(data.get('strokes', 0))))
    penalties = max(0, min(50, int(data.get('penalties', 0))))
  except (TypeError, ValueError):
    return jsonify({"status": "failed", "received": "Numbers only"}), 400
  _run("INSERT INTO GolfScore (event_id, pub_id, user_id, strokes, penalties, updated_by) VALUES (%s,%s,%s,%s,%s,%s) "
       "ON DUPLICATE KEY UPDATE strokes = VALUES(strokes), penalties = VALUES(penalties), updated_by = VALUES(updated_by)",
       [event_id, pub_id, user_id, strokes, penalties, session['user_id']])
  return jsonify({"status": "success", "received": {"strokes": strokes, "penalties": penalties}})
