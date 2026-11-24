"""Web push notifications (phones get them with the app closed; iPhones once CRAWLR is on the home screen).

Keys: VAPID_PUBLIC_KEY (base64url, uncompressed P-256 point, given to browsers) and VAPID_PRIVATE_KEY (PEM) in
the backend env. They're ours, not a human-supplied secret, so they live in the app's .env, not the vault.
Without them every notify_* call is a quiet no-op.
Sends happen in a background thread so a request never waits on push services. Dead subscriptions
(404/410 from the push service) are deleted.
"""
import json
import os
import threading
import uuid

from flask import Blueprint, jsonify, request, session

from .SQL_manager import _run

push = Blueprint('push', __name__)
VAPID_SUB = 'mailto:hello@pub-crawler.uk'


def _keys():
  pub, priv = os.getenv('VAPID_PUBLIC_KEY', '').strip(), os.getenv('VAPID_PRIVATE_KEY', '').strip().replace('\\n', '\n')
  return (pub, priv) if pub and priv else (None, None)


@push.route('/api/push/key')
def key():
  pub, _ = _keys()
  if not pub:
    return jsonify({"status": "failed", "received": "Notifications aren't set up"}), 503
  return jsonify({"status": "success", "received": {"key": pub}})


@push.route('/api/push/subscribe', methods=['POST'])
def subscribe():
  if 'user_id' not in session:
    return jsonify({"status": "failed", "received": "Not logged in"}), 401
  sub = (request.get_json(silent=True) or {}).get('subscription') or {}
  endpoint = str(sub.get('endpoint') or '')
  keys = sub.get('keys') or {}
  if not endpoint.startswith('https://') or len(endpoint) > 700 or not keys.get('p256dh') or not keys.get('auth'):
    return jsonify({"status": "failed", "received": "Bad subscription"}), 400
  _run("DELETE FROM PushSubscription WHERE endpoint = %s", [endpoint])
  _run("INSERT INTO PushSubscription (id, user_id, endpoint, p256dh, auth) VALUES (%s,%s,%s,%s,%s)",
       [str(uuid.uuid4()), session['user_id'], endpoint, str(keys['p256dh'])[:200], str(keys['auth'])[:100]])
  return jsonify({"status": "success", "received": True})


@push.route('/api/push/unsubscribe', methods=['POST'])
def unsubscribe():
  endpoint = str((request.get_json(silent=True) or {}).get('endpoint') or '')
  if 'user_id' in session and endpoint:
    _run("DELETE FROM PushSubscription WHERE endpoint = %s AND user_id = %s", [endpoint, session['user_id']])
  return jsonify({"status": "success", "received": True})


@push.route('/api/push/test', methods=['POST'])
def test():
  if 'user_id' not in session:
    return jsonify({"status": "failed", "received": "Not logged in"}), 401
  notify_users([session['user_id']], 'Notifications are on', "You'll hear about new missions, your tasks and the next pub.", '/')
  return jsonify({"status": "success", "received": True})


def _send(rows, payload):
  try:
    from pywebpush import webpush, WebPushException
  except ImportError:
    print('push: pywebpush not installed')
    return
  from py_vapid import Vapid
  _, priv = _keys()
  vapid = Vapid.from_pem(priv.encode())  # webpush() would read a plain string as base64 DER, not PEM
  for r in rows:
    try:
      webpush(subscription_info={'endpoint': r['endpoint'], 'keys': {'p256dh': r['p256dh'], 'auth': r['auth']}},
              data=payload, vapid_private_key=vapid, vapid_claims={'sub': VAPID_SUB}, ttl=3600, timeout=10)
      _run("UPDATE PushSubscription SET last_ok_at = NOW() WHERE id = %s", [r['id']])
    except WebPushException as e:
      code = getattr(e.response, 'status_code', None)
      if code in (404, 410):
        _run("DELETE FROM PushSubscription WHERE id = %s", [r['id']])
      else:
        print(f"push: send failed ({code}): {str(e)[:160]}")
    except Exception as e:
      print(f"push: send failed: {str(e)[:160]}")


def notify_users(user_ids, title, body, url='/', tag=None):
  user_ids = [u for u in set(user_ids or []) if u]
  if not user_ids or not _keys()[0]:
    return
  ph = ','.join(['%s'] * len(user_ids))
  try:
    rows = _run(f"SELECT id, endpoint, p256dh, auth FROM PushSubscription WHERE user_id IN ({ph})", user_ids) or []
  except Exception:
    return  # migration 0016 not run
  if rows:
    payload = json.dumps({'title': title[:80], 'body': body[:180], 'url': url, 'tag': tag or ''})
    threading.Thread(target=_send, args=(rows, payload), daemon=True).start()


def notify_event(event_id, title, body, url=None, exclude=None):
  """Everyone playing in a crawl (not the person who caused it)."""
  rows = _run("SELECT userID FROM Participant WHERE eventID = %s", [event_id]) or []
  ids = [r['userID'] for r in rows if r['userID'] != exclude]
  notify_users(ids, title, body, url or f'/event-play/{event_id}')
