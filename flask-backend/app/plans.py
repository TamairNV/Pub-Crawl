"""What each plan gets, in one place. Limits only bite when PAYMENTS_ENFORCE=1 (otherwise every crawl
behaves like Society, so going live "free first" blocks nobody).

  free    : FREE limits below; photos only for hunt photo missions (gallery, zip, videos locked: media.py)
  group   : paid £9.99, up to 10 players and 2 refs (organiser + 1 co-ref), unlimited teams, photos
  society : paid £15, unlimited everything, plus the society's name on the reveal/recap/poster
  code    : unlocked with a free-access code = society

A blocked action answers HTTP 402 with {"status": "failed", "received": <message>, "upgrade": {...}};
the frontend shows that as an "Unlock this crawl" prompt (src/app/shared/plan-prompt.ts).
"""
import os

from flask import jsonify

from .SQL_manager import _run

PLANS = {
  'free': {'label': 'Free', 'teams': 3, 'players': 8, 'refs': 1, 'media': False},
  'group': {'label': 'Group', 'teams': None, 'players': 10, 'refs': 2, 'media': True},
  'society': {'label': 'Society', 'teams': None, 'players': None, 'refs': None, 'media': True},
}
NEXT_PLAN = {'free': 'group', 'group': 'society'}
WHAT = {'teams': 'teams', 'players': 'players', 'refs': 'refs (you included)'}


def enforced():
  return os.getenv('PAYMENTS_ENFORCE') == '1'


def plan_key(event_id):
  """free / group / society for one crawl. Codes count as society; unknown or missing schema = society."""
  if not enforced():
    return 'society'
  try:
    rows = _run("SELECT paid_at, paid_tier FROM Event WHERE id = %s", [event_id])
  except Exception:
    return 'society'
  if not rows:
    return 'society'
  ev = rows[0]
  if not ev.get('paid_at'):
    return 'free'
  return 'group' if ev.get('paid_tier') == 'group' else 'society'


def limits(event_id):
  key = plan_key(event_id)
  return key, PLANS[key]


def usage(event_id):
  def n(sql):
    rows = _run(sql, [event_id]) or [{'n': 0}]
    return int(rows[0]['n'] or 0)
  return {
    'teams': n("SELECT COUNT(*) AS n FROM Team WHERE eventID = %s"),
    'players': n("SELECT COUNT(*) AS n FROM Participant WHERE eventID = %s"),
    'refs': 1 + n("SELECT COUNT(*) AS n FROM EventRef WHERE event_id = %s"),
  }


def room_for(event_id, what, adding=1):
  """How many more `what` (teams/players/refs) fit; None = unlimited."""
  _, plan = limits(event_id)
  cap = plan[what]
  if cap is None:
    return None
  return max(0, cap - usage(event_id)[what])


def blocked(event_id, what, adding=1):
  """A 402 response if adding `adding` more `what` would go over the plan, else None."""
  key, plan = limits(event_id)
  cap = plan[what]
  if cap is None:
    return None
  used = usage(event_id)[what]
  if used + adding <= cap:
    return None
  return upgrade_response(key, what, f"{plan['label']} crawls can have up to {cap} {WHAT[what]}.")


def media_blocked(event_id):
  key, plan = limits(event_id)
  if plan['media']:
    return None
  return upgrade_response(key, 'media', "The photo gallery and videos come with a Group or Society crawl.")


def upgrade_response(key, what, message):
  need = NEXT_PLAN.get(key, 'society')
  if what == 'media':
    need = 'group'
  tail = " Unlock this crawl to get more." if key == 'free' else " Upgrade to Society for unlimited."
  return jsonify({"status": "failed", "received": message + tail,
                  "upgrade": {"plan": key, "need": need, "limit": what}}), 402


def society_name(event_id):
  """The society's name for a Society crawl, else None (and None if migration 0011 hasn't run)."""
  try:
    rows = _run("SELECT society_name FROM Event WHERE id = %s", [event_id])
  except Exception:
    return None
  return (rows[0].get('society_name') if rows else None) or None


# ---- 20-day lock after the crawl starts ----
# A paid (or code-unlocked) crawl becomes read-only LOCK_DAYS after it STARTED (Event.started_at, set by the Start
# button or the first point), so it can't be reset and reused as a new crawl. It used to count from paid_at, which
# locked crawls that were unlocked weeks ahead (a society redeeming a code in December for a February social).
# A crawl that has not started never locks. Viewing, the recap and photos keep working; the OWNER can still change it.
LOCK_DAYS = 20

# POSTs that only read, or that are fine on a finished crawl
LOCK_EXEMPT = {
  '/api/t', '/api/feedback',  # usage insights: never blocked by a locked crawl
  '/api/get-teams', '/api/get-event-details', '/api/get-base-rules', '/api/get-locations-rules', '/api/get-user-points',
  '/api/get-event-photos', '/api/get-current-pub', '/api/get-mini-events', '/api/player-live-state', '/api/ref-live-state',
  '/api/event-refs', '/api/join-info', '/api/join-preview', '/api/event-features', '/api/payments/status',
  '/api/payments/confirm', '/api/recap', '/api/delete-event', '/api/set-society-name', '/api/get-user-events',
  '/api/get-events', '/api/me', '/api/logout-user', '/api/login-user', '/api/create-user', '/api/create-crawl',
  '/api/stripe/webhook', '/api/plans', '/api/rule-packs', '/api/healthz', '/api/payments/checkout',
  '/api/media/list', '/api/media/zip', '/api/golf/state', '/api/welfare/plan-doc', '/api/welfare/headcount',
  '/api/welfare/leaving', '/api/welfare/plan', '/api/route', '/api/hunt/state', '/api/hunt/route', '/api/push/subscribe', '/api/push/unsubscribe', '/api/push/test',  # getting home safe must always work, even on a finished crawl
}


def lock_info(event_id):
  """{'locks_at': datetime|None, 'locked': bool} for one crawl. Only paid/code crawls lock, only when enforced."""
  from datetime import datetime, timedelta
  if not enforced() or not event_id:
    return {'locks_at': None, 'locked': False}
  try:
    rows = _run("SELECT paid_at, started_at FROM Event WHERE id = %s", [event_id])
  except Exception:
    return {'locks_at': None, 'locked': False}
  paid_at = rows[0].get('paid_at') if rows else None
  started = rows[0].get('started_at') if rows else None
  if not paid_at or not started:
    return {'locks_at': None, 'locked': False}
  locks_at = max(paid_at, started) + timedelta(days=LOCK_DAYS)
  return {'locks_at': locks_at, 'locked': datetime.now() >= locks_at}


def lock_guard():
  """before_request: refuse changes to a locked crawl with HTTP 423 (frontend shows the plan popup)."""
  from flask import request, session
  if request.method != 'POST' or not request.path.startswith('/api/') or request.path in LOCK_EXEMPT:
    return None
  event_ids = set()
  if request.path == '/api/upload-media':
    import json as _json
    try:
      event_ids.add(str(_json.loads(request.form.get('metadata') or '{}').get('event_id') or ''))
    except ValueError:
      pass
  elif request.path == '/api/join':
    token = str((request.get_json(silent=True) or {}).get('token') or '')
    rows = _run("SELECT id FROM Event WHERE join_token = %s", [token]) if token else None
    if rows:
      event_ids.add(rows[0]['id'])
  elif request.form.get('event_id'):
    event_ids.add(str(request.form.get('event_id')))
  else:
    from .organisers import _event_ids_from_request
    event_ids = _event_ids_from_request()
  event_ids.discard('')
  if not event_ids:
    return None
  for eid in event_ids:
    info = lock_info(eid)
    if info['locked']:
      if session.get('user_id'):
        from .routes import is_owner
        if is_owner():
          return None
      when = info['locks_at'].strftime('%-d %b %Y')
      return jsonify({"status": "failed",
                      "received": f"This crawl finished on {when} ({LOCK_DAYS} days after it started), so it can't be "
                                  "changed any more. The recap and photos are still here. Start a new crawl for your next night out.",
                      "upgrade": {"plan": plan_key(eid), "need": "new", "limit": "locked"}}), 423
  return None


def public_plans():
  return {k: dict(v) for k, v in PLANS.items()}
