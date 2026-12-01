"""Scavenger-hunt crawls (Event.game_type = 'hunt'): every team moves at its own pace on its own route.

- Staggered start: each team's route is the pubs in a different order (rotated, or every other team reversed)
  so 30+ people don't hit the same door at once. The last pub is everyone's final venue (the finale).
- Time window per stop: "move on by" = arrival + stop_minutes.
- Clue unlocks (optional): the next pub's name stays hidden until the team solves its clue (Pub.clue, answers
  in Pub.clue_answers, default the pub's name); the ref can reveal it.
- Location tasks: hunt missions with a pub unlock for a team when that team checks in there.
  Side quests: missions with no pub, open all night. Bounties: first_only, the first team to finish gets it.
- Finale: arriving at the final venue after the cutoff costs late_penalty points (once per team).
Settings in Event.hunt_settings (JSON). Schema: migrations/0017_game_types_hunt_routes.sql.
"""
import json
import uuid
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run

hunt_routes = Blueprint('hunt_routes', __name__)

GAME_TYPES = ('rules', 'golf', 'hunt')
DEFAULTS = {'stagger': 'rotate', 'reveal': 'clue', 'stop_minutes': 40, 'cutoff': '', 'late_penalty': 5,
            'hint_penalty': 1, 'giveup_penalty': 3}


def _can_view(event_id):
  from .routes import can_view_event
  return bool(event_id) and 'user_id' in session and can_view_event(event_id)


def _can_manage(event_id):
  from .routes import can_manage_event
  return can_manage_event(event_id)


def _norm(s):
  s = ' '.join(str(s or '').lower().replace("'", '').replace('.', '').replace('&', 'and').split())
  return s[4:] if s.startswith('the ') else s


def game_type(event_id):
  try:
    g = (_run("SELECT game_type FROM Event WHERE id = %s", [event_id]) or [{}])[0].get('game_type')
  except Exception:
    return 'rules'
  return g if g in GAME_TYPES else 'rules'


def settings(event_id):
  try:
    raw = (_run("SELECT hunt_settings FROM Event WHERE id = %s", [event_id]) or [{}])[0].get('hunt_settings')
    s = {**DEFAULTS, **(json.loads(raw) if raw else {})}
  except Exception:
    s = dict(DEFAULTS)
  return s


def _cutoff(event_id, s):
  """Finale cutoff as a datetime today (or on the plan's date), or None."""
  t = s.get('cutoff')
  try:
    from .welfare import _plan
    plan = _plan(event_id)
  except Exception:
    plan = {}
  t = t or plan.get('finish_time')
  if not t:
    return None
  try:
    day = datetime.strptime(plan['date'], '%Y-%m-%d').date() if plan.get('date') else datetime.now().date()
    return datetime.combine(day, datetime.strptime(t, '%H:%M').time())
  except (ValueError, KeyError):
    return None


def _teams(event_id):
  return _run("SELECT id, name, colour FROM Team WHERE eventID = %s ORDER BY created_at, id", [event_id]) or []


def _pubs(event_id):
  return _run("SELECT id, name, order_index, clue, clue_answers, clue_hint FROM Pub WHERE eventID = %s ORDER BY order_index", [event_id]) or []


def build_routes(event_id, keep_progress=False):
  """(Re)make every team's route. Without keep_progress, arrivals and reveals are cleared."""
  s = settings(event_id)
  pubs = _pubs(event_id)
  teams = _teams(event_id)
  if not keep_progress:
    _run("DELETE FROM HuntTeamStop WHERE event_id = %s", [event_id])
  if not pubs or not teams:
    return 0
  final, rest = (pubs[-1], pubs[:-1]) if len(pubs) > 1 else (None, pubs)
  for i, t in enumerate(teams):
    k = len(rest)
    if s['stagger'] == 'rotate' and k:
      order = rest[i % k:] + rest[:i % k]
    elif s['stagger'] == 'reverse' and i % 2 == 1:
      order = list(reversed(rest))
    else:
      order = list(rest)
    if final:
      order.append(final)
    for seq, p in enumerate(order, 1):
      _run("INSERT INTO HuntTeamStop (event_id, team_id, pub_id, seq) VALUES (%s,%s,%s,%s) "
           "ON DUPLICATE KEY UPDATE seq = VALUES(seq)", [event_id, t['id'], p['id'], seq])
  return len(teams)


def _ensure_routes(event_id):
  """Rebuild routes (keeping check-ins) when teams or pubs were added, removed or reordered since they were made."""
  teams = {t['id'] for t in _teams(event_id)}
  pubs = [p['id'] for p in _pubs(event_id)]
  rows = _run("SELECT team_id, pub_id, seq FROM HuntTeamStop WHERE event_id = %s", [event_id]) or []
  have = {}
  for r in rows:
    have.setdefault(r['team_id'], []).append((r['seq'], r['pub_id']))
  stale = set(have) != teams or any(sorted(p for _, p in v) != sorted(pubs) for v in have.values())
  # The finale must be the last pub in setup order for every team
  if not stale and len(pubs) > 1:
    stale = any(max(v)[1] != pubs[-1] for v in have.values())
  if stale:
    gone = [t for t in have if t not in teams]
    for t in gone:
      _run("DELETE FROM HuntTeamStop WHERE event_id = %s AND team_id = %s", [event_id, t])
    if pubs:
      _run("DELETE FROM HuntTeamStop WHERE event_id = %s AND pub_id NOT IN (" + ",".join(["%s"] * len(pubs)) + ")", [event_id, *pubs])
    build_routes(event_id, keep_progress=True)


def team_stops(event_id, team_id):
  return _run("SELECT s.pub_id, s.seq, s.revealed_at, s.arrived_at, s.hint_at, s.gave_up_at, s.wrong_guesses, "
              "p.name, p.clue, p.clue_answers, p.clue_hint FROM HuntTeamStop s "
              "JOIN Pub p ON p.id = s.pub_id WHERE s.event_id = %s AND s.team_id = %s ORDER BY s.seq", [event_id, team_id]) or []


def arrived_pubs(event_id, team_id):
  """Pubs this team has checked in at (their location tasks are open)."""
  if not team_id:
    return set()
  return {r['pub_id'] for r in (_run("SELECT pub_id FROM HuntTeamStop WHERE event_id = %s AND team_id = %s AND arrived_at IS NOT NULL",
                                     [event_id, team_id]) or [])}


def _route_out(event_id, team_id, s, manager=False):
  stops = team_stops(event_id, team_id)
  now = datetime.now()
  nxt = next((x for x in stops if not x['arrived_at']), None)
  here = max((x for x in stops if x['arrived_at']), key=lambda x: x['seq'], default=None)
  out = []
  for x in stops:
    # With clues on, every stop (the first one too) stays hidden until solved, revealed or given up
    hidden = (s['reveal'] == 'clue' and not x['revealed_at'] and not x['arrived_at'] and x['clue'] and not manager)
    out.append({'pub_id': x['pub_id'], 'seq': x['seq'], 'name': None if hidden else x['name'],
                'clue': x['clue'] if hidden or manager else None, 'arrived': bool(x['arrived_at']),
                'has_hint': bool(x['clue_hint']), 'hint': x['clue_hint'] if (x['hint_at'] or manager) else None,
                'wrong': int(x['wrong_guesses'] or 0), 'gave_up': bool(x['gave_up_at']),
                'arrived_at': x['arrived_at'].strftime('%H:%M') if x['arrived_at'] else None,
                'final': x['seq'] == len(stops) and len(stops) > 1})
  move_on = None
  if here and nxt:
    mo = here['arrived_at'] + timedelta(minutes=int(s['stop_minutes'] or 40))
    move_on = {'at': mo.strftime('%H:%M'), 'seconds': int((mo - now).total_seconds())}
  return {'stops': out, 'next_seq': nxt['seq'] if nxt else None, 'here_seq': here['seq'] if here else None,
          'move_on': move_on, 'done': nxt is None and bool(stops)}


@hunt_routes.route('/api/hunt/route', methods=['POST'])
def my_route():
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  if game_type(event_id) != 'hunt':
    return jsonify({"status": "success", "received": {"active": False}})
  _ensure_routes(event_id)
  s = settings(event_id)
  from .hunt import _team_of
  team = _team_of(event_id, session['user_id'])
  cut = _cutoff(event_id, s)
  pubs = _pubs(event_id)
  from .lobby import is_started
  started = is_started(event_id)
  out = {'active': True, 'started': started, 'settings': s, 'team_id': team,
         'final': {'name': pubs[-1]['name'], 'cutoff': cut.strftime('%H:%M') if cut else None} if len(pubs) > 1 else None,
         'route': _route_out(event_id, team, s) if (team and started) else None}
  if _can_manage(event_id):
    board = []
    for t in _teams(event_id):
      r = _route_out(event_id, t['id'], s, manager=True)
      here = next((x for x in r['stops'] if x['seq'] == r['here_seq']), None)
      nxt = next((x for x in r['stops'] if x['seq'] == r['next_seq']), None)
      late = bool(_run("SELECT 1 FROM TeamPoint WHERE reason = %s", [f"hunt-late:{t['id']}"]))
      board.append({'team_id': t['id'], 'team': t['name'], 'colour': t['colour'], 'here': here['name'] if here else None,
                    'since': here['arrived_at'] if here else None, 'next': nxt['name'] if nxt else None,
                    'next_seq': r['next_seq'], 'total': len(r['stops']), 'done': r['done'], 'late': late,
                    'move_on': r['move_on'],
                    'needs_reveal': bool(started and nxt and s['reveal'] == 'clue' and nxt['clue'])})
    out['board'] = board
    out['pubs'] = [{'id': p['id'], 'name': p['name'], 'clue': p['clue'], 'clue_answers': p['clue_answers'],
                    'clue_hint': p['clue_hint']} for p in pubs]
  return jsonify({"status": "success", "received": out})


@hunt_routes.route('/api/hunt/checkin', methods=['POST'])
def checkin():
  """'We're here': the player's team arrives at its next stop (it must be revealed)."""
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can_view(event_id) or game_type(event_id) != 'hunt':
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  from .lobby import is_started
  if not is_started(event_id):
    return jsonify({"status": "failed", "received": "The hunt hasn't started yet. Wait for the ref to press Start."}), 409
  from .hunt import _team_of
  team = _team_of(event_id, session['user_id'])
  if not team:
    return jsonify({"status": "failed", "received": "Join a team first"}), 400
  s = settings(event_id)
  stops = team_stops(event_id, team)
  nxt = next((x for x in stops if not x['arrived_at']), None)
  if not nxt:
    return jsonify({"status": "failed", "received": "You've finished the route"}), 409
  if s['reveal'] == 'clue' and nxt['clue'] and not nxt['revealed_at']:
    return jsonify({"status": "failed", "received": "Solve the clue first"}), 409
  _run("UPDATE HuntTeamStop SET arrived_at = NOW(), revealed_at = COALESCE(revealed_at, NOW()) WHERE team_id = %s AND pub_id = %s",
       [team, nxt['pub_id']])
  late = False
  if nxt['seq'] == len(stops) and len(stops) > 1:
    cut = _cutoff(event_id, s)
    if cut and datetime.now() > cut and not _run("SELECT 1 FROM TeamPoint WHERE reason = %s", [f'hunt-late:{team}']):
      pen = int(s.get('late_penalty') or 0)
      if pen:
        _run("INSERT INTO TeamPoint (id, event_id, team_id, ref_id, point_number, reason) VALUES (%s,%s,%s,NULL,%s,%s)",
             [str(uuid.uuid4()), event_id, team, -pen, f'hunt-late:{team}'])
        late = True
  n_tasks = (_run("SELECT COUNT(*) AS n FROM HuntMission WHERE event_id = %s AND pub_id = %s", [event_id, nxt['pub_id']]) or [{'n': 0}])[0]['n']
  return jsonify({"status": "success", "received": {"pub": nxt['name'], "late": late, "tasks": int(n_tasks)}})


@hunt_routes.route('/api/hunt/undo-checkin', methods=['POST'])
def undo_checkin():
  """'Wrong pub, go back': the team's latest check-in is undone. The pub stays revealed (they already solved it)."""
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can_view(event_id) or game_type(event_id) != 'hunt':
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  from .hunt import _team_of
  team = _team_of(event_id, session['user_id'])
  stops = team_stops(event_id, team) if team else []
  here = max((x for x in stops if x['arrived_at']), key=lambda x: x['seq'], default=None)
  if not here:
    return jsonify({"status": "failed", "received": "Nothing to undo"}), 409
  _run("UPDATE HuntTeamStop SET arrived_at = NULL WHERE team_id = %s AND pub_id = %s", [team, here['pub_id']])
  if here['seq'] == len(stops):
    _run("DELETE FROM TeamPoint WHERE reason = %s", [f'hunt-late:{team}'])
  return jsonify({"status": "success", "received": {"pub": here['name']}})


@hunt_routes.route('/api/hunt/solve-clue', methods=['POST'])
def solve_clue():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or game_type(event_id) != 'hunt':
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  from .lobby import is_started
  if not is_started(event_id):
    return jsonify({"status": "failed", "received": "The hunt hasn't started yet. Wait for the ref to press Start."}), 409
  from .hunt import _team_of
  team = _team_of(event_id, session['user_id'])
  nxt = next((x for x in team_stops(event_id, team) if not x['arrived_at']), None) if team else None
  if not nxt:
    return jsonify({"status": "failed", "received": "No clue to solve"}), 409
  answers = {_norm(a) for a in (nxt['clue_answers'] or nxt['name']).split('|') if a.strip()} | {_norm(nxt['name'])}
  ok = _norm(data.get('answer')) in answers
  if ok:
    _run("UPDATE HuntTeamStop SET revealed_at = NOW() WHERE team_id = %s AND pub_id = %s", [team, nxt['pub_id']])
  else:
    _run("UPDATE HuntTeamStop SET wrong_guesses = wrong_guesses + 1 WHERE team_id = %s AND pub_id = %s", [team, nxt['pub_id']])
  return jsonify({"status": "success", "received": {"correct": ok, "pub": nxt['name'] if ok else None}})


def _penalise(event_id, team, pts, reason):
  """Take pts from the team once per reason."""
  if pts and not _run("SELECT 1 FROM TeamPoint WHERE reason = %s", [reason]):
    _run("INSERT INTO TeamPoint (id, event_id, team_id, ref_id, point_number, reason) VALUES (%s,%s,%s,NULL,%s,%s)",
         [str(uuid.uuid4()), event_id, team, -int(pts), reason])


@hunt_routes.route('/api/hunt/clue-help', methods=['POST'])
def clue_help():
  """A stuck team: 'hint' shows the clue's hint, 'give_up' shows the pub. Each costs points (settings), once per stop."""
  data = request.get_json(silent=True) or {}
  event_id, what = data.get('event_id'), data.get('what')
  if not _can_view(event_id) or game_type(event_id) != 'hunt' or what not in ('hint', 'give_up'):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  from .lobby import is_started
  if not is_started(event_id):
    return jsonify({"status": "failed", "received": "The hunt hasn't started yet. Wait for the ref to press Start."}), 409
  from .hunt import _team_of
  team = _team_of(event_id, session['user_id'])
  nxt = next((x for x in team_stops(event_id, team) if not x['arrived_at']), None) if team else None
  if not nxt or nxt['revealed_at']:
    return jsonify({"status": "failed", "received": "No clue to solve"}), 409
  s = settings(event_id)
  if what == 'hint':
    if not nxt['clue_hint']:
      return jsonify({"status": "failed", "received": "This clue has no hint"}), 409
    _run("UPDATE HuntTeamStop SET hint_at = COALESCE(hint_at, NOW()) WHERE team_id = %s AND pub_id = %s", [team, nxt['pub_id']])
    _penalise(event_id, team, s.get('hint_penalty') or 0, f"hunt-hint:{team}:{nxt['pub_id']}")
    return jsonify({"status": "success", "received": {"hint": nxt['clue_hint']}})
  _run("UPDATE HuntTeamStop SET gave_up_at = NOW(), revealed_at = NOW() WHERE team_id = %s AND pub_id = %s", [team, nxt['pub_id']])
  _penalise(event_id, team, s.get('giveup_penalty') or 0, f"hunt-giveup:{team}:{nxt['pub_id']}")
  return jsonify({"status": "success", "received": {"pub": nxt['name']}})


@hunt_routes.route('/api/hunt/reveal', methods=['POST'])
def reveal():
  """Ref: show a stuck team its next pub."""
  data = request.get_json(silent=True) or {}
  event_id, team = data.get('event_id'), data.get('team_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  nxt = next((x for x in team_stops(event_id, team) if not x['arrived_at']), None)
  if nxt:
    _run("UPDATE HuntTeamStop SET revealed_at = NOW() WHERE team_id = %s AND pub_id = %s", [team, nxt['pub_id']])
    from .push import notify_users
    ids = [r['userID'] for r in (_run("SELECT userID FROM Participant WHERE eventID = %s AND teamID = %s", [event_id, team]) or [])]
    notify_users(ids, f"Next pub: {nxt['name']}", "The ref revealed it. Tap for the route.", f'/event-play/{event_id}')
  return jsonify({"status": "success", "received": True})


@hunt_routes.route('/api/hunt/route-settings', methods=['POST'])
def route_settings():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  s = settings(event_id)
  v = data.get('settings') or {}
  if v.get('stagger') in ('rotate', 'reverse', 'same'):
    s['stagger'] = v['stagger']
  if v.get('reveal') in ('show', 'clue'):
    s['reveal'] = v['reveal']
  for k, lo, hi in (('stop_minutes', 10, 180), ('late_penalty', 0, 50), ('hint_penalty', 0, 20), ('giveup_penalty', 0, 50)):
    if k in v:
      try:
        s[k] = max(lo, min(hi, int(v[k])))
      except (TypeError, ValueError):
        pass
  if 'cutoff' in v:
    c = str(v['cutoff'] or '')[:5]
    s['cutoff'] = c if (not c or (len(c) == 5 and c[2] == ':')) else s['cutoff']
  _run("UPDATE Event SET hunt_settings = %s WHERE id = %s", [json.dumps(s), event_id])
  if data.get('rebuild') or 'stagger' in v:
    build_routes(event_id)
  return jsonify({"status": "success", "received": s})


@hunt_routes.route('/api/hunt/set-clue', methods=['POST'])
def set_clue():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  clue = ' '.join(str(data.get('clue') or '').split())[:300] or None
  answers = '|'.join(a.strip() for a in str(data.get('answers') or '').replace(',', '|').split('|') if a.strip())[:300] or None
  hint = ' '.join(str(data.get('hint') or '').split())[:300] or None
  _run("UPDATE Pub SET clue = %s, clue_answers = %s, clue_hint = %s WHERE id = %s AND eventID = %s",
       [clue, answers, hint, data.get('pub_id'), event_id])
  return jsonify({"status": "success", "received": True})


def apply_game_type(event_id, g):
  """Set the game type and the matching feature switches."""
  from .setup_wizard import set_features
  # Each type owns its scoring switch; leaving the hunt gives pub rules back (the hunt turns them off).
  # Pub golf has ONE score (strokes): the extras that give points (wheel, secret missions) go off, and come back
  # when the crawl leaves golf (Tamair 2026-12-01: 'in pub golf points should all be in one thing').
  prev = game_type(event_id)
  _run("UPDATE Event SET game_type = %s WHERE id = %s", [g, event_id])
  back = {**({'pub_rules': True} if prev == 'hunt' else {}), **({'wheel': True, 'secret_missions': True} if prev == 'golf' else {})}
  if g == 'golf':
    set_features(event_id, {'pub_golf': True, 'hunt': False, 'wheel': False, 'secret_missions': False,
                            **({'pub_rules': True} if prev == 'hunt' else {})})
  elif g == 'hunt':
    set_features(event_id, {'hunt': True, 'teams': True, 'pub_golf': False, 'pub_rules': False,
                            **({'wheel': True, 'secret_missions': True} if prev == 'golf' else {})})
    build_routes(event_id, keep_progress=True)
  else:
    set_features(event_id, {'pub_golf': False, 'hunt': False, **back})


@hunt_routes.route('/api/set-game-type', methods=['POST'])
def set_game_type():
  data = request.get_json(silent=True) or {}
  event_id, g = data.get('event_id'), data.get('game_type')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  if g not in GAME_TYPES:
    return jsonify({"status": "failed", "received": "Unknown game type"}), 400
  apply_game_type(event_id, g)
  return jsonify({"status": "success", "received": {"game_type": g}})
