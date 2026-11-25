"""Secret missions: one tap in Ref Mode deals every player a random secret mission. It arrives as a task on
their screen (only they see it); they tap Done when they've pulled it off and the ref confirms for the points.
Uses the existing PlayerTask flow (assign_player_task_sql)."""
import random

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run
from .organisers import event_manager_required

missions = Blueprint('missions', __name__)

MISSIONS = [
  ("Banana", "Get someone on another team to say the word 'banana'.", 2),
  ("High five", "Get a stranger to high-five you without asking for one.", 2),
  ("Seat swap", "Get someone to swap seats with you without telling them why.", 2),
  ("Accent creep", "Slowly turn your accent Australian over 10 minutes. Nobody can call you out.", 3),
  ("Echo", "Repeat the last word someone said three times in one pub without being caught.", 2),
  ("Fake fact", "Convince someone of a made-up fact about this pub.", 3),
  ("Compliment chain", "Get three people to compliment your shoes.", 3),
  ("Name drop", "Get someone to call you by a nickname you invented.", 3),
  ("Selfie bomb", "Appear in the background of someone else's photo.", 2),
  ("Song request", "Get a song of your choice played in one of the pubs.", 3),
  ("Rhyme time", "Say a full sentence that rhymes, out loud, and get someone to rhyme back.", 2),
  ("Copycat", "Copy the ref's drink order at the next bar without them noticing.", 2),
  ("Thumbs up", "Get five different people to give you a thumbs up.", 2),
  ("Napkin art", "Draw a portrait of someone on a napkin and get them to sign it.", 2),
  ("Mystery word", "Use the word 'flabbergasted' in conversation three times.", 2),
  ("Birthday", "Get a stranger to wish you happy birthday (it isn't).", 3),
  ("Handshake", "Teach someone a secret handshake and do it twice later.", 2),
  ("Waiter", "Carry someone else's drink back from the bar for them, unasked.", 1),
  ("Time check", "Ask three different people the time within one pub.", 1),
  ("Group photo", "Get people from three different teams into one photo.", 3),
]
MISSION_PREFIX = 'Secret mission: '


@missions.route('/api/deal-secret-missions', methods=['POST'])
@event_manager_required
def deal():
  """Give every player without an open secret mission a random one (different missions where possible)."""
  from .mini_events_manager import assign_player_task_sql
  data = request.get_json(silent=True) or {}
  event_id = data.get('event_id')
  from .setup_wizard import get_features
  if not get_features(event_id).get('secret_missions', True):
    return jsonify({"status": "failed", "received": "Secret missions are switched off for this crawl"}), 400
  players = _run("SELECT p.userID FROM Participant p WHERE p.eventID = %s", [event_id]) or []
  busy = {r['user_id'] for r in (_run(
    "SELECT user_id FROM PlayerTask WHERE event_id = %s AND title LIKE %s AND status IN ('pending', 'ready_to_spin', 'awaiting_target')",
    [event_id, MISSION_PREFIX + '%']) or [])}
  deck = MISSIONS[:]
  random.shuffle(deck)
  dealt = 0
  for i, p in enumerate(x for x in players if x['userID'] not in busy):
    name, desc, pts = deck[i % len(deck)]
    ok = assign_player_task_sql(event_id=event_id, user_id=p['userID'], assigned_by=session['user_id'],
                                title=MISSION_PREFIX + name,
                                description=desc + " Keep it secret! Tap Done when you've pulled it off; the ref confirms.",
                                reward_type='add_points', reward_points=pts)
    dealt += 1 if ok else 0
  from .push import notify_users
  notify_users([p['userID'] for p in players if p['userID'] not in busy], "Your secret mission is here",
               "Only you can see it. Open CRAWLR, and keep it quiet.", f'/event-play/{event_id}')
  return jsonify({"status": "success", "received": {"dealt": dealt, "already": len(busy)}})
