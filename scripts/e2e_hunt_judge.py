"""Staging test for Tamair's hunt test (2026-11-25): photo missions wait for the ref before they score, a rejected
mission tells the team to try again (and can be redone), bonus points show on the player's card, and checking in
at a pub shows its location tasks straight away (no waiting for the next poll).
Run with scripts/e2e-hunt-judge.sh (STAGING only: creates and purges an "E2E hunt judge" crawl)."""
import io, os, uuid
from playwright.sync_api import sync_playwright
from PIL import Image

BASE = __import__('os').environ.get('BASE') or 'http://127.0.0.1:8109'
OUT = '/out'
results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:300]) if extra and not cond else ''))

def mkapi(pg):
    def api(path, body=None):
        return pg.evaluate("""async ([path, body]) => { const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})});
          let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, body: j}; }""", [path, body])
    return api

buf = io.BytesIO(); Image.new('RGB', (64, 64), (200, 80, 40)).save(buf, 'JPEG'); JPG = list(buf.getvalue())

def upload(pg, ev, mission_id, name='x.jpg'):
    return pg.evaluate("""async ([ev, mid, bytes, name]) => { const blob = new Blob([new Uint8Array(bytes)], {type: 'image/jpeg'});
      const fd = new FormData(); fd.append('event_id', ev); fd.append('file_uuid', crypto.randomUUID()); fd.append('chunk_index', '0');
      fd.append('total_chunks', '1'); fd.append('size', String(blob.size)); fd.append('name', name); if (mid) fd.append('hunt_mission_id', mid);
      fd.append('chunk', blob, name); const r = await fetch('/api/media/upload-chunk', {method: 'POST', body: fd}); return r.status; }""", [ev, mission_id, JPG, name])

with sync_playwright() as p:
    b = p.chromium.launch()
    oc = b.new_context(); og = oc.new_page(); api = mkapi(og)
    og.goto(BASE + '/login'); og.wait_for_timeout(400)
    check('owner login', api('/api/login-user', {'name': 'tamair', 'passkey': os.environ['PW']})['body']['status'] == 'success')
    ev = api('/api/create-crawl', {'name': 'E2E hunt judge'})['body']['received']
    try:
        api('/api/quick-setup', {'event_id': ev, 'teams': 1, 'pubs': ['The Crown', 'The Ship'], 'pack_id': 'classic'})
        api('/api/set-game-type', {'event_id': ev, 'game_type': 'hunt'})
        api('/api/hunt/route-settings', {'event_id': ev, 'settings': {'reveal': 'show', 'stagger': 'same'}})
        pubs = api('/api/hunt/route', {'event_id': ev})['body']['received']['pubs']
        side = api('/api/hunt/mission', {'event_id': ev, 'title': 'Pub dog', 'kind': 'photo', 'points': 3})['body']['received']['id']
        loc = api('/api/hunt/mission', {'event_id': ev, 'title': 'Crown task', 'kind': 'ref', 'points': 2, 'pub_id': pubs[0]['id']})['body']['received']['id']
        token = api('/api/join-info', {'event_id': ev})['body']['received']['token']

        pc = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); pp = pc.new_page(); pa = mkapi(pp)
        pp.goto(BASE + '/login'); pp.wait_for_timeout(300)
        check('player joins', pa('/api/join', {'token': token, 'name': 'Judge Jo'})['body']['status'] == 'success')
        api('/api/start-crawl', {'event_id': ev, 'countdown': 0})

        def score():
            st = pa('/api/hunt/state', {'event_id': ev})['body']['received']
            return (st['board'][0]['points'] if st['board'] else 0), st
        # --- free crawl: mission photos upload, the gallery stays locked ---
        check('free: plain gallery photo refused (402)', upload(pp, ev, None) == 402)
        check('free: video for a mission refused (402)', upload(pp, ev, side, 'x.mp4') == 402)
        # --- photo waits for the ref ---
        check('photo upload accepted', upload(pp, ev, side) == 200); pp.wait_for_timeout(2500)
        pts, st = score()
        check('photo: pending, no points yet', st['my_status'].get(side) == 'pending' and pts == 0, (st['my_status'], pts))
        q = [x for x in api('/api/hunt/state', {'event_id': ev})['body']['received']['queue'] if x['mission_id'] == side]
        check('ref queue has the photo as pending', q and q[0]['status'] == 'pending', q)

        # --- player screen shows "Waiting for the ref" ---
        pp.goto(BASE + f'/event-play/{ev}'); pp.wait_for_timeout(2500)
        check('player card says Waiting for the ref', 'Waiting for the ref' in pp.locator('app-hunt').inner_text())

        # --- reject -> try again shown, can resend ---
        api('/api/hunt/judge', {'submission_id': q[0]['id'], 'action': 'reject'})
        pp.wait_for_timeout(9000)
        txt = pp.locator('app-hunt').inner_text()
        check('rejected: card says Rejected, try again', 'Rejected by the ref' in txt, txt[:300])
        check('rejected: pop-up shown', pp.locator('app-hunt .pop').count() == 1 and 'Rejected' in pp.locator('app-hunt .pop').inner_text())
        check('rejected: Photo button is back', pp.locator('app-hunt .m:has-text("Pub dog") label.file').count() == 1)
        pp.screenshot(path=f'{OUT}/hunt_rejected.png', full_page=True)
        check('resend after reject accepted', upload(pp, ev, side) == 200); pp.wait_for_timeout(2500)
        q = [x for x in api('/api/hunt/state', {'event_id': ev})['body']['received']['queue'] if x['mission_id'] == side and x['status'] == 'pending']
        check('resend: back in the queue once (no duplicate)', len(q) == 1, q)

        # --- approve -> points, bonus -> badge ---
        api('/api/hunt/judge', {'submission_id': q[0]['id'], 'action': 'approve'})
        pts, st = score(); check('approve: +3 points', pts == 3 and st['my_status'][side] == 'approved', (pts, st['my_status']))
        api('/api/hunt/judge', {'submission_id': q[0]['id'], 'action': 'bonus', 'bonus': 2})
        pts, st = score(); check('bonus: +2 on top (5)', pts == 5 and st['my_bonus'].get(side) == 2, (pts, st.get('my_bonus')))
        pp.wait_for_timeout(9000)
        check('player card shows +2 bonus', '+2 bonus' in pp.locator('app-hunt').inner_text())
        pp.screenshot(path=f'{OUT}/hunt_bonus.png', full_page=True)
        api('/api/hunt/judge', {'submission_id': q[0]['id'], 'action': 'bonus', 'bonus': 0})
        pts, _ = score(); check('bonus taken back (3)', pts == 3, pts)

        # --- free crawl: gallery, zip and old photo list locked; the ref still sees the photo to judge ---
        ml = pa('/api/media/list', {'event_id': ev})['body']['received']
        check('free: gallery locked, 0 items, says 2 hunt photos waiting', ml.get('locked') and ml['items'] == [] and ml['locked_count'] == 2, ml)
        check('free: zip refused (402)', pa('/api/media/zip', {'event_id': ev})['status'] == 402)
        check('free: old photo list refused (402)', pa('/api/get-event-photos', {'event_id': ev})['status'] == 402)
        check('free: players get no photo feed', pa('/api/hunt/state', {'event_id': ev})['body']['received']['feed'] == [])
        pp.goto(BASE + f'/map-view/{ev}'); pp.wait_for_timeout(2000)
        gt = pp.locator('.notice').inner_text() if pp.locator('.notice').count() else ''
        check('free: gallery page shows "2 hunt photos are waiting"', '2 hunt photos are waiting' in gt, gt)
        pp.screenshot(path=f'{OUT}/gallery_locked.png')
        pp.goto(BASE + f'/event-play/{ev}'); pp.wait_for_timeout(2500)
        # --- check-in shows the location task at once ---
        check('location task hidden before check-in', 'Crown task' not in pp.locator('app-hunt').inner_text())
        pp.click('app-hunt-route button.go:has-text("We\'re here")'); pp.wait_for_timeout(1500)
        check('check-in: location task shows within 1.5 s', 'Crown task' in pp.locator('app-hunt').inner_text())

        # --- ref screen: bonus button is labelled, points shown ---
        og.goto(BASE + '/login'); og.fill('input[name=username]', 'tamair'); og.fill('input[name=password]', os.environ['PW'])
        og.click('button[type=submit]'); og.wait_for_timeout(2000)
        og.goto(BASE + f'/ref/{ev}'); og.wait_for_timeout(3000)
        rtxt = og.locator('app-hunt').inner_text()
        check('ref queue: "+2 bonus" button and points given', '+2 bonus' in rtxt and 'pts given' in rtxt, rtxt[:400])
        og.locator('app-hunt').screenshot(path=f'{OUT}/hunt_ref_queue.png')
    finally:
        api('/api/delete-event', {'event_id': ev}); api('/api/purge-event', {'event_id': ev})
    b.close()

fails = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(fails)}/{len(results)} passed")
raise SystemExit(1 if fails else 0)
