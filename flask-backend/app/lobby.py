"""Lobby and start button.

A new crawl waits in a lobby (Event.started_at IS NULL): people join, sort out accounts, teams and notifications,
and nobody sees a clue or route yet. The leader (organiser or any co-ref) presses Start: teamless players are put in
the smallest teams, hunt routes are made fresh, everyone gets a push, and after a short countdown (started_at a few
seconds ahead) every team gets its first riddle at the same moment.

Messy nights it copes with:
- late joiners after the start are placed in the smallest team by /api/join and get their team's current clue;
- teams with nobody in them are skipped from the start warning list but keep a route (players may join later);
- an accidental Start can be undone until a team checks in (hunt) or a point is scored;
- rules / pub golf crawls start by themselves the first time the ref moves the pub or gives a point,
  so a ref who never presses Start doesn't leave players stuck in the lobby;
- crawls made before this feature have started_at set by migration 0019.
"""
import random
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run

lobby = Blueprint('lobby', __name__)

COUNTDOWN = 10  # seconds between pressing Start and the first riddles appearing


def started_at(event_id):
  try:
    return (_run("SELECT started_at FROM Event WHERE id = %s", [event_id]) or [{}])[0].get('started_at')
  except Exception:
    return datetime(2000, 1, 1)  # column missing (old DB): behave as before, always started


def ended_at(event_id):
  """When the ref ended the crawl (None while it's on). Tolerates a DB without migration 0020."""
  try:
    return (_run("SELECT ended_at FROM Event WHERE id = %s", [event_id]) or [{}])[0].get('ended_at')
  except Exception:
    return None


def is_started(event_id):
  s = started_at(event_id)
  return s is not None and s <= datetime.now()


def mark_started(event_id):
  """Rules / golf crawls: the first ref action starts the crawl if nobody pressed Start."""
  try:
    from .hunt_routes import game_type
    if game_type(event_id) == 'hunt':
      return  # a hunt only starts from the Start button (fresh routes, countdown, everyone at once)
    _run("UPDATE Event SET started_at = NOW() WHERE id = %s AND started_at IS NULL", [event_id])
  except Exception:
    pass


def _players(event_id):
  from .setup_wizard import _players as players
  return players(event_id)


def place_teamless(event_id):
  """Put players without a team into the smallest teams. Returns how many moved."""
  teams = [t['id'] for t in (_run("SELECT id FROM Team WHERE eventID = %s ORDER BY created_at", [event_id]) or [])]
  if not teams:
    return 0
  players = _players(event_id)
  counts = {t: 0 for t in teams}
  for p in players:
    if p['teamID'] in counts:
      counts[p['teamID']] += 1
  loose = [p for p in players if p['teamID'] not in counts]
  random.shuffle(loose)
  for p in loose:
    smallest = min(counts.values())
    t = random.choice([t for t, n in counts.items() if n == smallest])
    counts[t] += 1
    _run("UPDATE Participant SET teamID = %s WHERE eventID = %s AND userID = %s", [t, event_id, p['userID']])
  return len(loose)


def _can(event_id, manage=False):
  from .routes import can_view_event
  from .organisers import can_manage_event
  if not event_id or 'user_id' not in session or not can_view_event(event_id):
    return False
  return can_manage_event(event_id) if manage else True


def _state(event_id):
  from .hunt_routes import game_type
  s = started_at(event_id)
  now = datetime.now()
  me = session['user_id']
  rows = _run(
    "SELECT p.userID, p.teamID, u.name, u.role, t.name AS team, t.colour, "
    "(SELECT COUNT(*) FROM PushSubscription ps WHERE ps.user_id = p.userID) AS push "
    "FROM Participant p JOIN User u ON u.id = p.userID LEFT JOIN Team t ON t.id = p.teamID WHERE p.eventID = %s", [event_id]) or []
  playing = {p['userID'] for p in _players(event_id)}
  players = [r for r in rows if r['userID'] in playing]
  teams = _run("SELECT id, name, colour FROM Team WHERE eventID = %s ORDER BY created_at", [event_id]) or []
  mine = next((r for r in rows if r['userID'] == me), None)
  e = ended_at(event_id) if s is not None else None
  out = {
    'ended': e is not None,
    'ended_at': e.strftime('%H:%M') if e else None,
    'started': s is not None and s <= now,
    'starts_in_ms': int((s - now).total_seconds() * 1000) if s and s > now else 0,
    'started_at': s.strftime('%H:%M') if s else None,
    'game_type': game_type(event_id),
    'me': {'name': mine['name'], 'guest': mine['role'] == 'guest', 'team': mine['team'], 'colour': mine['colour'],
           'push': bool(mine['push'])} if mine else None,
  }
  if _can(event_id, manage=True):
    out['manage'] = {
      'players': len(players),
      'guests': sum(1 for r in players if r['role'] == 'guest'),
      'no_team': [r['name'] for r in players if not r['teamID']],
      'no_push': sum(1 for r in players if not r['push']),
      'teams': [{'name': t['name'], 'colour': t['colour'], 'players': sum(1 for r in players if r['teamID'] == t['id'])} for t in teams],
      'pubs': int((_run("SELECT COUNT(*) AS n FROM Pub WHERE eventID = %s", [event_id]) or [{'n': 0}])[0]['n']),
      'can_undo': s is not None and not _has_progress(event_id),
    }
    if out['game_type'] == 'hunt':
      from .hunt_routes import settings as hunt_settings, _pubs
      pubs = _pubs(event_id)
      out['manage']['riddles'] = hunt_settings(event_id)['reveal'] == 'clue'
      out['manage']['no_clue'] = [p['name'] for p in pubs if not (p['clue'] or '').strip()]
  return out


def _has_progress(event_id):
  return bool(_run("SELECT 1 FROM HuntTeamStop WHERE event_id = %s AND arrived_at IS NOT NULL LIMIT 1", [event_id]) or
              _run("SELECT 1 FROM Point WHERE eventID = %s LIMIT 1", [event_id]))


@lobby.route('/api/lobby', methods=['POST'])
def lobby_state():
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  return jsonify({"status": "success", "received": _state(event_id)})


@lobby.route('/api/start-crawl', methods=['POST'])
def start_crawl():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can(event_id, manage=True):
    return jsonify({"status": "failed", "received": "Only the organiser or a ref can start the crawl"}), 403
  if started_at(event_id) is not None:
    return jsonify({"status": "success", "received": _state(event_id)})  # double tap / two refs: already going
  if not (_run("SELECT 1 FROM Pub WHERE eventID = %s LIMIT 1", [event_id])):
    return jsonify({"status": "failed", "received": "Add at least one pub first"}), 409
  from .hunt_routes import game_type, build_routes
  gtype = game_type(event_id)
  if gtype == 'hunt' and not _run("SELECT 1 FROM Team WHERE eventID = %s LIMIT 1", [event_id]):
    return jsonify({"status": "failed", "received": "A scavenger hunt needs teams. Add some first"}), 409
  moved = place_teamless(event_id)
  if gtype == 'hunt':
    build_routes(event_id)  # fresh routes for the teams as they are now
  countdown = max(0, min(30, int(data.get('countdown', COUNTDOWN) or 0)))
  _run("UPDATE Event SET started_at = %s WHERE id = %s AND started_at IS NULL",
       [datetime.now().replace(microsecond=0) + timedelta(seconds=countdown), event_id])
  try:
    from .push import notify_event
    title = "The hunt is on!" if gtype == 'hunt' else "The crawl is starting!"
    notify_event(event_id, title, "Open the app for your first clue." if gtype == 'hunt' else "Open the app to play.",
                 f'/event-play/{event_id}', exclude=session.get('user_id'))
  except Exception as e:
    print(f"start push failed: {e}")
  out = _state(event_id)
  out['placed'] = moved
  return jsonify({"status": "success", "received": out})


@lobby.route('/api/end-crawl', methods=['POST'])
def end_crawl():
  """End of the night: every phone swaps to 'That's a wrap! See the results'. Scores can still be fixed after."""
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can(event_id, manage=True):
    return jsonify({"status": "failed", "received": "Only the organiser or a ref can end the crawl"}), 403
  s = started_at(event_id)
  if s is None or s > datetime.now():
    return jsonify({"status": "failed", "received": "It hasn't started yet"}), 409
  if ended_at(event_id) is None:
    _run("UPDATE Event SET ended_at = NOW() WHERE id = %s AND ended_at IS NULL", [event_id])
    try:
      from .push import notify_event
      notify_event(event_id, "That's a wrap!", "Open the app to see who won.", f'/recap/{event_id}', exclude=session.get('user_id'))
    except Exception as e:
      print(f"end push failed: {e}")
  return jsonify({"status": "success", "received": _state(event_id)})


@lobby.route('/api/reopen-crawl', methods=['POST'])
def reopen_crawl():
  """Ended it by mistake (or the night carried on): back to live."""
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can(event_id, manage=True):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  _run("UPDATE Event SET ended_at = NULL WHERE id = %s", [event_id])
  return jsonify({"status": "success", "received": _state(event_id)})


@lobby.route('/api/unstart-crawl', methods=['POST'])
def unstart_crawl():
  """Pressed Start by mistake: back to the lobby, as long as nobody has checked in or scored yet."""
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can(event_id, manage=True):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  if _has_progress(event_id):
    return jsonify({"status": "failed", "received": "Teams have already checked in or scored, so it can't go back to the lobby"}), 409
  _run("UPDATE Event SET started_at = NULL WHERE id = %s", [event_id])
  _run("UPDATE HuntTeamStop SET revealed_at = NULL, hint_at = NULL, gave_up_at = NULL, wrong_guesses = 0 WHERE event_id = %s", [event_id])
  return jsonify({"status": "success", "received": _state(event_id)})
