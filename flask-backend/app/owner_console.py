"""Owner console: business numbers for the OWNER only (GET /api/owner/overview).

Read-only. Everything comes from the app DB: crawls, people, plans and money (EventPayment, paid ones only),
activity (Point, Checkin, Photo, TeamPoint, GolfScore, HuntSubmission) and logins.
"""
import json
from datetime import datetime, timedelta

from flask import Blueprint, jsonify

from .SQL_manager import _run
from .routes import owner_required

owner_console = Blueprint('owner_console', __name__)

WEEKS = 12
LIVE_HOURS = 3
FEATURES = ('teams', 'general_rules', 'pub_rules', 'wheel', 'awards', 'photos', 'qr_join', 'welfare', 'hunt', 'pub_golf', 'headcount', 'secret_missions')

# Last activity per crawl: the newest timestamp across everything players and refs do during a crawl
_ACTIVITY = """
  SELECT ev, MAX(t) AS t FROM (
    SELECT eventID AS ev, MAX(created_at) AS t FROM Point GROUP BY eventID
    UNION ALL SELECT event_id, MAX(created_at) FROM TeamPoint GROUP BY event_id
    UNION ALL SELECT event_id, MAX(`at`) FROM Checkin GROUP BY event_id
    UNION ALL SELECT event_id, MAX(time_taken) FROM Photo GROUP BY event_id
    UNION ALL SELECT event_id, MAX(updated_at) FROM GolfScore GROUP BY event_id
    UNION ALL SELECT event_id, MAX(created_at) FROM HuntSubmission GROUP BY event_id
    UNION ALL SELECT eventID, MAX(joined_at) FROM Participant GROUP BY eventID
  ) a GROUP BY ev"""


def _n(sql, args=None):
  r = _run(sql, args or []) or [{}]
  v = list(r[0].values())[0] if r[0] else 0
  return int(v or 0)


def _iso(d):
  return d.strftime('%Y-%m-%d %H:%M') if d else None


def _plan_of(e):
  if e['paid_at'] is not None:
    return 'code' if e['unlocked_by_code'] else (e['paid_tier'] or 'group')
  return 'free'


def _weeks():
  """Monday of each of the last WEEKS weeks, oldest first."""
  today = datetime.now().date()
  monday = today - timedelta(days=today.weekday())
  return [monday - timedelta(weeks=i) for i in range(WEEKS - 1, -1, -1)]


def _weekly(sql, since):
  """sql returns rows (wk DATE, n) where wk is the Monday of the week."""
  got = {str(r['wk']): float(r['n'] or 0) for r in (_run(sql, [since]) or [])}
  return [got.get(str(w), 0) for w in _weeks()]


@owner_console.route('/api/owner/overview', methods=['GET'])
@owner_required
def overview():
  now = datetime.now()
  since = _weeks()[0]
  wk = "DATE(DATE_SUB({c}, INTERVAL WEEKDAY({c}) DAY))"

  events = _run(
    "SELECT e.id, e.name, e.created_at, e.paid_at, e.paid_tier, e.unlocked_by_code, e.game_type, e.features, e.society_name, "
    "e.max_players, u.name AS organiser, "
    "(SELECT COUNT(*) FROM Team t WHERE t.eventID = e.id) AS teams, "
    "(SELECT COUNT(*) FROM Participant p WHERE p.eventID = e.id) AS players, "
    "(SELECT COUNT(*) FROM Participant p JOIN User pu ON pu.id = p.userID WHERE p.eventID = e.id AND pu.role = 'guest') AS guests, "
    "(SELECT COUNT(*) FROM Pub b WHERE b.eventID = e.id) AS pubs, "
    "(SELECT COUNT(*) FROM EventRef r WHERE r.event_id = e.id) AS corefs, "
    "(SELECT COUNT(*) FROM Point pt WHERE pt.eventID = e.id) AS points, "
    "(SELECT COUNT(*) FROM Photo ph WHERE ph.event_id = e.id) AS photos, "
    "(SELECT COALESCE(SUM(amount_total), 0) FROM EventPayment pay WHERE pay.event_id = e.id AND pay.status = 'paid') AS paid_pence, "
    "act.t AS last_activity "
    "FROM Event e LEFT JOIN User u ON u.id = e.owner_user_id "
    f"LEFT JOIN ({_ACTIVITY}) act ON act.ev = e.id "
    "WHERE e.deleted_at IS NULL ORDER BY e.created_at DESC") or []

  crawls, type_mix, plan_mix = [], {}, {}
  feat_on = {f: 0 for f in FEATURES}
  live_cut = now - timedelta(hours=LIVE_HOURS)
  for e in events:
    plan = _plan_of(e)
    gt = e['game_type'] or 'rules'
    type_mix[gt] = type_mix.get(gt, 0) + 1
    plan_mix[plan] = plan_mix.get(plan, 0) + 1
    try:
      f = json.loads(e['features']) if e['features'] else {}
    except ValueError:
      f = {}
    for k in FEATURES:
      # crawls made before switches existed have everything on except the later modes
      if f.get(k, k not in ('hunt', 'pub_golf')):
        feat_on[k] += 1
    last = e['last_activity']
    status = 'live' if last and last >= live_cut else ('played' if (e['points'] or e['photos'] or (last and e['players'])) else 'setup')
    crawls.append({
      'id': e['id'], 'name': e['name'], 'created_at': _iso(e['created_at']), 'organiser': e['organiser'],
      'type': gt, 'plan': plan, 'society': e['society_name'], 'paid': round(int(e['paid_pence'] or 0) / 100, 2),
      'teams': int(e['teams']), 'players': int(e['players']), 'guests': int(e['guests']), 'pubs': int(e['pubs']),
      'refs': 1 + int(e['corefs']), 'points': int(e['points']), 'photos': int(e['photos']),
      'last_activity': _iso(last), 'status': status,
    })

  n_events = len(events) or 1
  paid_crawls = sum(1 for c in crawls if c['plan'] not in ('free',))
  revenue = _n("SELECT COALESCE(SUM(amount_total), 0) FROM EventPayment WHERE status = 'paid'") / 100
  revenue_30 = _n("SELECT COALESCE(SUM(amount_total), 0) FROM EventPayment WHERE status = 'paid' AND paid_at >= NOW() - INTERVAL 30 DAY") / 100
  checkouts = _n("SELECT COUNT(*) FROM EventPayment")
  checkouts_paid = _n("SELECT COUNT(*) FROM EventPayment WHERE status = 'paid'")

  kpis = {
    'crawls': len(events),
    'crawls_30d': sum(1 for e in events if e['created_at'] and e['created_at'] >= now - timedelta(days=30)),
    'live_now': sum(1 for c in crawls if c['status'] == 'live'),
    'played': sum(1 for c in crawls if c['status'] != 'setup'),
    'paid_crawls': paid_crawls,
    'conversion': round(100 * paid_crawls / n_events, 1) if events else 0,
    'revenue': revenue, 'revenue_30d': revenue_30,
    'checkouts': checkouts, 'checkouts_paid': checkouts_paid,
    'accounts': _n("SELECT COUNT(*) FROM User WHERE role <> 'guest'"),
    'guests': _n("SELECT COUNT(*) FROM User WHERE role = 'guest'"),
    'players_total': _n("SELECT COUNT(DISTINCT userID) FROM Participant"),
    'avg_players': round(sum(c['players'] for c in crawls) / n_events, 1) if events else 0,
    'points': _n("SELECT COUNT(*) FROM Point"),
    'photos': _n("SELECT COUNT(*) FROM Photo"),
    'organisers': len({c['organiser'] for c in crawls if c['organiser']}),
    'codes_used': _n("SELECT COUNT(*) FROM AccessCodeUse"),
    'push_subs': _n("SELECT COUNT(*) FROM PushSubscription"),
    'failed_logins_24h': _n("SELECT COUNT(*) FROM LoginAttempt WHERE success = 0 AND created_at >= NOW() - INTERVAL 1 DAY"),
  }

  weekly = {
    'labels': [w.strftime('%d %b') for w in _weeks()],
    'crawls': _weekly(f"SELECT {wk.format(c='created_at')} AS wk, COUNT(*) AS n FROM Event WHERE deleted_at IS NULL AND created_at >= %s GROUP BY wk", since),
    'accounts': _weekly(f"SELECT {wk.format(c='created_at')} AS wk, COUNT(*) AS n FROM User WHERE role <> 'guest' AND created_at >= %s GROUP BY wk", since),
    'guests': _weekly(f"SELECT {wk.format(c='created_at')} AS wk, COUNT(*) AS n FROM User WHERE role = 'guest' AND created_at >= %s GROUP BY wk", since),
    'points': _weekly(f"SELECT {wk.format(c='created_at')} AS wk, COUNT(*) AS n FROM Point WHERE created_at >= %s GROUP BY wk", since),
    'revenue': _weekly(f"SELECT {wk.format(c='paid_at')} AS wk, SUM(amount_total) / 100 AS n FROM EventPayment WHERE status = 'paid' AND paid_at >= %s GROUP BY wk", since),
  }

  payments = [{'at': _iso(r['created_at']), 'crawl': r['name'], 'tier': r['tier'], 'amount': round(int(r['amount_total'] or 0) / 100, 2),
               'status': r['status'], 'by': r['by_name']}
              for r in (_run("SELECT p.created_at, p.tier, p.amount_total, p.status, e.name, u.name AS by_name FROM EventPayment p "
                             "LEFT JOIN Event e ON e.id = p.event_id LEFT JOIN User u ON u.id = p.created_by "
                             "ORDER BY p.created_at DESC LIMIT 15") or [])]

  organisers = {}
  for c in crawls:
    if not c['organiser']:
      continue
    o = organisers.setdefault(c['organiser'], {'name': c['organiser'], 'crawls': 0, 'players': 0, 'paid': 0.0, 'last': None})
    o['crawls'] += 1; o['players'] += c['players']; o['paid'] += c['paid']
    o['last'] = max(filter(None, [o['last'], c['created_at']]), default=None)
  top_org = sorted(organisers.values(), key=lambda o: (-o['crawls'], -o['players']))[:10]

  people = [{'name': r['name'], 'role': r['role'], 'joined': _iso(r['created_at']), 'crawls': int(r['crawls']),
             'organised': int(r['organised'])}
            for r in (_run("SELECT u.name, u.role, u.created_at, "
                           "(SELECT COUNT(*) FROM Participant p WHERE p.userID = u.id) AS crawls, "
                           "(SELECT COUNT(*) FROM Event e WHERE e.owner_user_id = u.id AND e.deleted_at IS NULL) AS organised "
                           "FROM User u WHERE u.role <> 'guest' ORDER BY u.created_at DESC LIMIT 200") or [])]

  return jsonify({"status": "success", "received": {
    'generated_at': _iso(now), 'kpis': kpis, 'weekly': weekly, 'crawls': crawls,
    'type_mix': type_mix, 'plan_mix': plan_mix,
    'features': {k: round(100 * v / n_events) for k, v in feat_on.items()} if events else {},
    'payments': payments, 'organisers': top_org, 'people': people,
  }})
