"""Hunt mode (feature switch 'hunt', off by default): missions teams complete during the crawl.

Kinds:
  photo  a team member uploads a photo (it also lands in the crawl's Photos); waits for the ref to approve it before it scores
  text   a quiz answer, checked automatically against one or more accepted answers (any case); wrong = try again
  ref    "show the ref": the team taps We did it, the ref approves
Flash missions: the ref drops one with a timer ("10 minutes: photo with a dog, +5"); after that it closes.
Points go to the team as TeamPoint rows (reason 'hunt:<submission>'), so the normal standings include them.
One counted submission per team per mission. Schema: migrations/0015_hunt.sql.
"""
import json
import os
import threading
import uuid
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run

hunt = Blueprint('hunt', __name__)
KINDS = ('photo', 'text', 'ref')

PACKS = {
  'pub': [
    ("Team selfie with the bar staff", "Everyone in your team plus someone working behind the bar.", 'photo', 3, None),
    ("Human pyramid", "A (safe!) team pyramid. Two levels count.", 'photo', 4, None),
    ("Strangers' toast", "A photo of your team toasting with a group you didn't know before tonight.", 'photo', 3, None),
    ("Pub dog", "A photo with a dog (with the owner's OK).", 'photo', 3, None),
    ("Oldest thing in the pub", "Find and photograph the oldest-looking thing in any pub.", 'photo', 2, None),
    ("Beer mat tower", "Build a tower of at least 10 beer mats and photograph it standing.", 'photo', 2, None),
    ("Spell the crawl", "Spell CRAWL with your bodies.", 'photo', 3, None),
    ("Name the pub", "What year was the first pub on the route opened? (Ask the staff.)", 'text', 2, None),
    ("Bar trivia", "What's the most popular drink here tonight? Ask the staff; the ref checks.", 'ref', 2, None),
    ("Sing it", "Your whole team sings a chorus in front of the ref.", 'ref', 3, None),
    ("Accent swap", "Order a round in an accent without breaking. The ref must witness it.", 'ref', 3, None),
    ("Sign here", "Get a signature from someone called Sam (any spelling) on a napkin.", 'photo', 3, None),
  ],
  'christmas': [
    ("Christmas jumper line-up", "Your whole team in Christmas jumpers in one photo.", 'photo', 3, None),
    ("Tree hugger", "A team photo with a Christmas tree.", 'photo', 2, None),
    ("Secret Santa", "A photo swapping a small gift with another team.", 'photo', 3, None),
    ("Carol for the ref", "Sing a whole chorus of a carol to the ref.", 'ref', 3, None),
    ("Reindeer names", "Name all of Santa's reindeer to the ref (8, or 9 with Rudolph).", 'ref', 3, None),
    ("Christmas number one", "Which song was the UK Christmas number one in 2021?", 'text', 2, "merry christmas|merry christmas ed sheeran|ed sheeran"),
    ("Cracker joke", "A photo of the worst cracker joke you can find, written on a napkin.", 'photo', 2, None),
  ],
}


def _can_view(event_id):
  from .routes import can_view_event
  return bool(event_id) and 'user_id' in session and can_view_event(event_id)


def _can_manage(event_id):
  from .routes import can_manage_event
  return can_manage_event(event_id)


def _norm(s):
  return ' '.join(str(s or '').lower().replace("'", '').replace('.', '').split())


def _team_of(event_id, user_id):
  rows = _run("SELECT teamID FROM Participant WHERE eventID = %s AND userID = %s", [event_id, user_id]) or []
  return rows[0]['teamID'] if rows else None


def _award(sub_id, event_id, team_id, points, reason):
  if team_id and points:
    _run("INSERT INTO TeamPoint (id, event_id, team_id, ref_id, point_number, reason) VALUES (%s,%s,%s,%s,%s,%s)",
         [str(uuid.uuid4()), event_id, team_id, session.get('user_id'), points, reason])


def _unaward(sub_id):
  _run("DELETE FROM TeamPoint WHERE reason IN (%s, %s)", [f'hunt:{sub_id}', f'hunt-bonus:{sub_id}'])


ROLLOUTS = ('start', 'pub', 'manual')


def _missions(event_id):
  return _run("SELECT id, title, description, kind, answers, points, flash_until, sort_order, pub_id, released_at, first_only FROM HuntMission "
              "WHERE event_id = %s ORDER BY flash_until IS NULL, sort_order, created_at", [event_id]) or []


def _rollout(event_id):
  try:
    r = (_run("SELECT hunt_rollout FROM Event WHERE id = %s", [event_id]) or [{}])[0].get('hunt_rollout')
  except Exception:
    r = None
  return r if r in ROLLOUTS else 'start'


def _pubs(event_id):
  return _run("SELECT id, name, order_index FROM Pub WHERE eventID = %s ORDER BY order_index", [event_id]) or []


def _current_index(event_id, pubs):
  cur = (_run("SELECT current_pub_id FROM Event WHERE id = %s", [event_id]) or [{}])[0].get('current_pub_id')
  for i, p in enumerate(pubs):
    if p['id'] == cur:
      return i
  return 0  # not started yet: the first pub's missions are out


def _unlocked(m, rollout, pub_index, cur_index):
  """Can players see this mission now?"""
  if m['flash_until'] or m['released_at']:
    return True
  if rollout == 'manual':
    return False
  if rollout == 'pub' and m['pub_id']:
    return pub_index.get(m['pub_id'], 0) <= cur_index
  return True


def _unlocker(event_id, team_id=None):
  """A function m -> bool: is this mission open for this team right now?"""
  from .hunt_routes import game_type, arrived_pubs
  if game_type(event_id) == 'hunt':
    here = arrived_pubs(event_id, team_id)
    return lambda m: bool(m['flash_until'] or m['released_at'] or not m['pub_id'] or m['pub_id'] in here)
  rollout = _rollout(event_id)
  pubs = _pubs(event_id)
  idx = {p['id']: i for i, p in enumerate(pubs)}
  cur = _current_index(event_id, pubs)
  return lambda m: _unlocked(m, rollout, idx, cur)


def visible_missions(event_id, team_id=None):
  ok = _unlocker(event_id, team_id)
  return [m for m in _missions(event_id) if ok(m)]


def _claimed_by(mission_id):
  rows = _run("SELECT t.name FROM HuntSubmission s LEFT JOIN Team t ON t.id = s.team_id WHERE s.mission_id = %s "
              "AND s.status IN ('approved', 'pending') ORDER BY s.created_at LIMIT 1", [mission_id]) or []
  return (rows[0]['name'] or 'another team') if rows else None


def _mission_out(m, now, manager):
  out = {'id': m['id'], 'title': m['title'], 'description': m['description'], 'kind': m['kind'], 'points': int(m['points'])}
  if m['flash_until']:
    out['flash_until'] = m['flash_until'].isoformat()
    out['flash_open'] = m['flash_until'] > now
    out['flash_seconds'] = max(0, int((m['flash_until'] - now).total_seconds()))
  if manager and m['kind'] == 'text':
    out['answers'] = m['answers']
  return out


@hunt.route('/api/hunt/state', methods=['POST'])
def state():
  event_id = (request.get_json(silent=True) or {}).get('event_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  manager = bool(_can_manage(event_id))
  now = datetime.now()
  rollout = _rollout(event_id)
  pubs = _pubs(event_id)
  from .hunt_routes import game_type
  gtype = game_type(event_id)
  my_team_early = _team_of(event_id, session['user_id'])
  ok = _unlocker(event_id, my_team_early)
  all_missions = _missions(event_id)
  missions = []
  locked_count = 0
  from .lobby import is_started
  waiting = gtype == 'hunt' and not is_started(event_id)  # hunt missions appear when the leader presses Start
  for m in all_missions:
    open_now = (ok(m) and not waiting) if not (manager and gtype == 'hunt') else True
    if not open_now and not manager:
      locked_count += 1
      continue
    out_m = _mission_out(m, now, manager)
    out_m['unlocked'] = open_now
    out_m['pub_id'] = m['pub_id']
    out_m['pub'] = next((p['name'] for p in pubs if p['id'] == m['pub_id']), None)
    out_m['scope'] = 'flash' if m['flash_until'] else ('bounty' if m['first_only'] else ('location' if m['pub_id'] else 'side'))
    if m['first_only']:
      out_m['claimed_by'] = _claimed_by(m['id'])
    missions.append(out_m)
  subs = _run("SELECT s.id, s.mission_id, s.team_id, s.user_id, s.photo_id, s.answer, s.status, s.bonus, s.created_at, "
              "u.name AS by_name, t.name AS team, t.colour FROM HuntSubmission s JOIN User u ON u.id = s.user_id "
              "LEFT JOIN Team t ON t.id = s.team_id WHERE s.event_id = %s ORDER BY s.created_at DESC", [event_id]) or []
  my_team = _team_of(event_id, session['user_id'])
  points = {m['id']: m['points'] for m in missions}
  board = {}
  for s in subs:
    if s['status'] == 'approved' and s['team_id']:
      b = board.setdefault(s['team_id'], {'team_id': s['team_id'], 'team': s['team'], 'colour': s['colour'], 'points': 0, 'done': 0})
      b['points'] += points.get(s['mission_id'], 0) + int(s['bonus'] or 0); b['done'] += 1

  def sub_out(s):
    stem = (s['photo_id'] or '').rsplit('/', 1)[-1].rsplit('.', 1)[0]
    return {'id': s['id'], 'mission_id': s['mission_id'], 'team_id': s['team_id'], 'team': s['team'], 'colour': s['colour'],
            'by': s['by_name'], 'status': s['status'], 'bonus': int(s['bonus'] or 0), 'answer': s['answer'],
            'photo': ('/' + s['photo_id']) if s['photo_id'] else None,
            'thumb': f'/static/uploads/thumbs/{stem}.jpg' if s['photo_id'] else None,
            'mine': s['team_id'] == my_team and my_team is not None}

  mine = {}
  my_bonus = {}
  for s in subs:  # my team's best status per mission: approved > pending > rejected
    if s['team_id'] != my_team or my_team is None:
      continue
    rank = {'approved': 3, 'pending': 2, 'rejected': 1}.get(s['status'], 0)
    if rank > mine.get(s['mission_id'], (0, None))[0]:
      mine[s['mission_id']] = (rank, s['status'])
    if s['status'] == 'approved' and s['bonus']:
      my_bonus[s['mission_id']] = int(s['bonus'])
  out = {'missions': missions, 'rollout': rollout, 'locked_count': locked_count, 'game_type': gtype, 'waiting': waiting,
         'pubs': [{'id': p['id'], 'name': p['name']} for p in pubs], 'my_team': my_team, 'my_status': {k: v[1] for k, v in mine.items()}, 'my_bonus': my_bonus,
         'board': sorted(board.values(), key=lambda b: -b['points']), 'can_manage': manager,
         'feed': [sub_out(s) for s in subs if s['photo_id'] and s['status'] != 'rejected'][:40]}
  from .plans import media_blocked
  if not manager and media_blocked(event_id):
    out['feed'] = []  # free crawl: the photo wall is part of the paid gallery
  if manager:
    out['queue'] = [sub_out(s) for s in subs if s['status'] == 'pending'] + \
                   [sub_out(s) for s in subs if s['status'] == 'approved' and s['photo_id']][:20]
  return jsonify({"status": "success", "received": out})


@hunt.route('/api/hunt/mission', methods=['POST'])
def save_mission():
  """Create (no id) or update a mission; delete with {delete: true}. Flash: {flash_minutes: n}."""
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  mid = data.get('id')
  if mid and data.get('delete'):
    _run("DELETE FROM HuntMission WHERE id = %s AND event_id = %s", [mid, event_id])
    _run("DELETE FROM TeamPoint WHERE event_id = %s AND reason LIKE %s AND reason NOT IN "
         "(SELECT CONCAT('hunt:', id) FROM HuntSubmission WHERE event_id = %s)", [event_id, 'hunt:%', event_id])
    return jsonify({"status": "success", "received": True})
  title = ' '.join(str(data.get('title') or '').split())[:120]
  kind = data.get('kind') if data.get('kind') in KINDS else 'photo'
  if not title:
    return jsonify({"status": "failed", "received": "Give the mission a name"}), 400
  try:
    points = max(0, min(50, int(data.get('points', 2))))
  except (TypeError, ValueError):
    points = 2
  answers = '|'.join(a.strip() for a in str(data.get('answers') or '').replace(',', '|').split('|') if a.strip())[:400] or None
  if kind == 'text' and not answers:
    return jsonify({"status": "failed", "received": "Add at least one accepted answer"}), 400
  flash = None
  if data.get('flash_minutes'):
    try:
      flash = datetime.now() + timedelta(minutes=max(1, min(120, int(data['flash_minutes']))))
    except (TypeError, ValueError):
      flash = None
  desc = str(data.get('description') or '').strip()[:400] or None
  if mid:
    _run("UPDATE HuntMission SET title=%s, description=%s, kind=%s, answers=%s, points=%s WHERE id=%s AND event_id=%s",
         [title, desc, kind, answers, points, mid, event_id])
  else:
    mid = str(uuid.uuid4())
    n = (_run("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM HuntMission WHERE event_id = %s", [event_id]) or [{'n': 1}])[0]['n']
    pub_id = data.get('pub_id') or None
    if pub_id and not _run("SELECT 1 FROM Pub WHERE id = %s AND eventID = %s", [pub_id, event_id]):
      pub_id = None
    _run("INSERT INTO HuntMission (id, event_id, title, description, kind, answers, points, flash_until, sort_order, pub_id, released_at, first_only) "
         "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)", [mid, event_id, title, desc, kind, answers, points, flash, n, pub_id,
                                                         datetime.now() if flash else None, 1 if data.get('first_only') else 0])
    if flash:
      from .push import notify_event
      notify_event(event_id, f"Flash mission: {title}", f"{data.get('flash_minutes')} minutes, {points} pts. Go!", exclude=session.get('user_id'))
  return jsonify({"status": "success", "received": {"id": mid}})


@hunt.route('/api/hunt/add-pack', methods=['POST'])
def add_pack():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  pack = PACKS.get(data.get('pack') or 'pub')
  if not pack:
    return jsonify({"status": "failed", "received": "Unknown pack"}), 400
  have = {_norm(m['title']) for m in _missions(event_id)}
  n = (_run("SELECT COALESCE(MAX(sort_order), 0) AS n FROM HuntMission WHERE event_id = %s", [event_id]) or [{'n': 0}])[0]['n']
  added = 0
  for title, desc, kind, pts, answers in pack:
    if _norm(title) in have:
      continue
    n += 1; added += 1
    _run("INSERT INTO HuntMission (id, event_id, title, description, kind, answers, points, sort_order) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)",
         [str(uuid.uuid4()), event_id, title, desc, kind, answers, pts, n])
  return jsonify({"status": "success", "received": {"added": added}})


def _open_mission(event_id, mission_id, team_id=None):
  rows = _run("SELECT * FROM HuntMission WHERE id = %s AND event_id = %s", [mission_id, event_id]) or []
  if not rows:
    return None, "Mission not found"
  m = rows[0]
  from .hunt_routes import game_type
  from .lobby import is_started
  if game_type(event_id) == 'hunt' and not is_started(event_id):
    return None, "The hunt hasn't started yet"
  if m['flash_until'] and m['flash_until'] <= datetime.now():
    return None, "Too late: that flash mission has closed"
  if not any(v['id'] == mission_id for v in visible_missions(event_id, team_id)):
    return None, "That mission isn't open for your team yet"
  if m.get('first_only'):
    by = _claimed_by(mission_id)
    if by:
      return None, f"Too late: {by} claimed that bounty"
  return m, None


def _already_done(mission_id, team_id):
  return bool(team_id and _run("SELECT 1 FROM HuntSubmission WHERE mission_id = %s AND team_id = %s AND status IN ('approved', 'pending')",
                              [mission_id, team_id]))


def submit_photo(event_id, mission_id, user_id, photo_rel):
  """Called by media.py after a photo for a mission has been processed. It waits for the ref (status 'pending');
  points (and a bounty claim) only land when the ref approves it in /api/hunt/judge."""
  team = _team_of(event_id, user_id)
  m, err = _open_mission(event_id, mission_id, team)
  if not m or m['kind'] != 'photo':
    return
  if _already_done(mission_id, team):
    return  # the photo still lands in Photos
  sid = str(uuid.uuid4())
  _run("INSERT INTO HuntSubmission (id, mission_id, event_id, team_id, user_id, photo_id, status) VALUES (%s,%s,%s,%s,%s,%s,'pending')",
       [sid, mission_id, event_id, team, user_id, photo_rel])


def _bounty_claimed(event_id, m, team):
  name = ((_run("SELECT name FROM Team WHERE id = %s", [team]) or [{}])[0].get('name')) if team else None
  from .push import notify_event
  notify_event(event_id, f"Bounty claimed: {m['title']}", f"{name or 'A team'} got there first.")


@hunt.route('/api/hunt/submit', methods=['POST'])
def submit():
  """Text answers and 'show the ref' missions. Photos go through /api/media/upload-chunk with hunt_mission_id."""
  data = request.get_json(silent=True) or {}
  event_id, mission_id = data.get('event_id'), data.get('mission_id')
  if not _can_view(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  team = _team_of(event_id, session['user_id'])
  m, err = _open_mission(event_id, mission_id, team)
  if not m:
    return jsonify({"status": "failed", "received": err}), 409
  if _already_done(mission_id, team):
    return jsonify({"status": "failed", "received": "Your team has already done this one"}), 409
  sid = str(uuid.uuid4())
  if m['kind'] == 'text':
    given = _norm(data.get('answer'))[:200]
    if not given:
      return jsonify({"status": "failed", "received": "Type your answer"}), 400
    ok = given in {_norm(a) for a in (m['answers'] or '').split('|')}
    _run("INSERT INTO HuntSubmission (id, mission_id, event_id, team_id, user_id, answer, status) VALUES (%s,%s,%s,%s,%s,%s,%s)",
         [sid, mission_id, event_id, team, session['user_id'], given, 'approved' if ok else 'rejected'])
    if ok:
      _award(sid, event_id, team, int(m['points']), f'hunt:{sid}')
      if m.get('first_only'):
        _bounty_claimed(event_id, m, team)
    return jsonify({"status": "success", "received": {"correct": ok}})
  if m['kind'] == 'ref':
    _run("INSERT INTO HuntSubmission (id, mission_id, event_id, team_id, user_id, status) VALUES (%s,%s,%s,%s,%s,'pending')",
         [sid, mission_id, event_id, team, session['user_id']])
    return jsonify({"status": "success", "received": {"pending": True}})
  return jsonify({"status": "failed", "received": "Send a photo for this one"}), 400


@hunt.route('/api/hunt/settings', methods=['POST'])
def settings():
  """{event_id, rollout: start | pub | manual}. Switching to 'pub' shares missions without a pub across the pubs."""
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  rollout = data.get('rollout')
  if rollout not in ROLLOUTS:
    return jsonify({"status": "failed", "received": "Unknown rollout"}), 400
  _run("UPDATE Event SET hunt_rollout = %s WHERE id = %s", [rollout, event_id])
  if rollout == 'pub':
    pubs = _pubs(event_id)
    todo = [m for m in _missions(event_id) if not m['pub_id'] and not m['flash_until']]
    if pubs:
      for i, m in enumerate(todo):
        _run("UPDATE HuntMission SET pub_id = %s WHERE id = %s", [pubs[i * len(pubs) // max(1, len(todo))]['id'], m['id']])
  return jsonify({"status": "success", "received": {"rollout": rollout}})


@hunt.route('/api/hunt/set-pub', methods=['POST'])
def set_pub():
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  pub_id = data.get('pub_id') or None
  if pub_id and not _run("SELECT 1 FROM Pub WHERE id = %s AND eventID = %s", [pub_id, event_id]):
    return jsonify({"status": "failed", "received": "Pub not found"}), 404
  _run("UPDATE HuntMission SET pub_id = %s WHERE id = %s AND event_id = %s", [pub_id, data.get('mission_id'), event_id])
  return jsonify({"status": "success", "received": True})


@hunt.route('/api/hunt/release', methods=['POST'])
def release():
  """Ref releases one mission ({mission_id}) or the next locked one ({next: true}); everyone gets a notification."""
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  if not _can_view(event_id) or not _can_manage(event_id):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  visible = {m['id'] for m in visible_missions(event_id)}
  locked = [m for m in _missions(event_id) if m['id'] not in visible]
  if data.get('mission_id'):
    locked = [m for m in locked if m['id'] == data['mission_id']]
  if not locked:
    return jsonify({"status": "failed", "received": "No missions left to release"}), 409
  m = locked[0]
  _run("UPDATE HuntMission SET released_at = NOW() WHERE id = %s", [m['id']])
  from .push import notify_event
  notify_event(event_id, f"New mission: {m['title']}", f"{int(m['points'])} pts. Open CRAWLR to take it on.", exclude=session.get('user_id'))
  return jsonify({"status": "success", "received": {"id": m['id'], "left": len(locked) - 1}})


# A ref's stray tap on Next pub, undone at once, used to buzz every phone twice ('Next stop: The Ship', then
# 'Next stop: The Crown'). The push now waits this long and only goes if the crawl is still at that pub (#55).
PUB_PUSH_DELAY = float(os.getenv('PUB_PUSH_DELAY', '10'))


def push_pub_change_if_current(event_id, pub_id, by_user=None):
  row = (_run("SELECT current_pub_id FROM Event WHERE id = %s", [event_id]) or [{}])[0]
  if row.get('current_pub_id') == pub_id:
    on_pub_change(event_id, pub_id, by_user)


def schedule_pub_change(event_id, pub_id, by_user=None, delay=None):
  def go():
    try:
      push_pub_change_if_current(event_id, pub_id, by_user)
    except Exception as e:
      print(f"pub change notify failed: {e}")
  t = threading.Timer(PUB_PUSH_DELAY if delay is None else delay, go)
  t.daemon = True
  t.start()
  return t


def on_pub_change(event_id, pub_id, by_user=None):
  """Called when the ref moves the crawl on: tell everyone, and say if missions unlocked."""
  from .push import notify_event
  pubs = _pubs(event_id)
  name = next((p['name'] for p in pubs if p['id'] == pub_id), 'the next pub')
  body = "Tap for directions."
  try:
    if _rollout(event_id) == 'pub':
      n = sum(1 for m in _missions(event_id) if m['pub_id'] == pub_id and not m['flash_until'])
      if n:
        body = f"{n} new hunt mission{'s' if n != 1 else ''} unlocked here. " + body
  except Exception:
    pass
  notify_event(event_id, f"Next stop: {name}", body, exclude=by_user)


@hunt.route('/api/hunt/judge', methods=['POST'])
def judge():
  """Ref: {submission_id, action: approve | reject | bonus, bonus?: n}."""
  data = request.get_json(silent=True) or {}
  rows = _run("SELECT s.*, m.points, m.title, m.first_only FROM HuntSubmission s JOIN HuntMission m ON m.id = s.mission_id WHERE s.id = %s",
              [data.get('submission_id')]) or []
  if not rows:
    return jsonify({"status": "failed", "received": "Not found"}), 404
  s = rows[0]
  if not _can_view(s['event_id']) or not _can_manage(s['event_id']):
    return jsonify({"status": "failed", "received": "Forbidden"}), 403
  action = data.get('action')
  if action == 'approve':
    if s['status'] != 'approved':
      if s['first_only']:  # bounty: only the first approved team scores
        other = _run("SELECT 1 FROM HuntSubmission WHERE mission_id = %s AND status = 'approved' AND id <> %s", [s['mission_id'], s['id']])
        if other:
          return jsonify({"status": "failed", "received": "Another team already has this bounty"}), 409
      _run("UPDATE HuntSubmission SET status = 'approved' WHERE id = %s", [s['id']])
      _award(s['id'], s['event_id'], s['team_id'], int(s['points']), f"hunt:{s['id']}")
      _tell_team(s, f"Approved: {s['title']}", f"+{int(s['points'])} pts for your team.")
      if s['first_only']:
        _bounty_claimed(s['event_id'], s, s['team_id'])
  elif action == 'reject':
    _unaward(s['id'])
    _run("UPDATE HuntSubmission SET status = 'rejected', bonus = 0 WHERE id = %s", [s['id']])
    _tell_team(s, f"Rejected: {s['title']}", "The ref didn't accept that one. Try again!")
  elif action == 'bonus':
    try:
      bonus = max(0, min(20, int(data.get('bonus', 2))))
    except (TypeError, ValueError):
      bonus = 2
    _run("DELETE FROM TeamPoint WHERE reason = %s", [f"hunt-bonus:{s['id']}"])
    _run("UPDATE HuntSubmission SET bonus = %s WHERE id = %s", [bonus, s['id']])
    if s['status'] == 'approved':
      _award(s['id'], s['event_id'], s['team_id'], bonus, f"hunt-bonus:{s['id']}")
      if bonus:
        _tell_team(s, f"Bonus! +{bonus} pts", f"The ref loved your {s['title']}.")
  else:
    return jsonify({"status": "failed", "received": "Unknown action"}), 400
  return jsonify({"status": "success", "received": True})


def _tell_team(s, title, body):
  """Push to the submitting team's phones (best effort)."""
  if not s.get('team_id'):
    return
  try:
    from .push import notify_users
    ids = [r['userID'] for r in (_run("SELECT userID FROM Participant WHERE eventID = %s AND teamID = %s", [s['event_id'], s['team_id']]) or [])]
    notify_users(ids, title, body, url=f"/event-play/{s['event_id']}", tag=f"hunt-{s['id']}")
  except Exception:
    pass
