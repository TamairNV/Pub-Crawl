"""What each plan gets, in one place. Limits only bite when PAYMENTS_ENFORCE=1 (otherwise every crawl
behaves like Society, so going live "free first" blocks nobody).

  free    : FREE limits below, no photos/videos
  group   : paid £9.99, up to 15 players and 2 refs (organiser + 1 co-ref), unlimited teams, photos
  society : paid £15, unlimited everything, plus the society's name on the reveal/recap/poster
  code    : unlocked with a free-access code = society

A blocked action answers HTTP 402 with {"status": "failed", "received": <message>, "upgrade": {...}};
the frontend shows that as an "Unlock this crawl" prompt (src/app/shared/plan-prompt.ts).
"""
import os

from flask import jsonify

from .SQL_manager import _run

PLANS = {
  'free': {'label': 'Free', 'teams': 3, 'players': 10, 'refs': 1, 'media': False},
  'group': {'label': 'Group', 'teams': None, 'players': 15, 'refs': 2, 'media': True},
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
  return upgrade_response(key, 'media', "Photos and videos come with a Group or Society crawl.")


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


def public_plans():
  return {k: dict(v) for k, v in PLANS.items()}
