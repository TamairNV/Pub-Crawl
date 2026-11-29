// CRAWLR marketing site: makes the little app previews playable. Nothing is sent anywhere.
(function () {
  'use strict';
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $(id) { return document.getElementById(id); }
  // Restart a one-off animation, and take the class back off when it ends: the
  // leaderboard re-appends all of its rows on every tap, and re-inserting an
  // element replays an animation class still sitting on it, which made every
  // row bounce at once once each had been tapped.
  function unpop(e) { if (e.target === e.currentTarget) e.currentTarget.classList.remove(e.currentTarget._pop); }
  function pop(el, cls) {
    if (el._pop !== cls) { el._pop = cls; el.addEventListener('animationend', unpop); el.addEventListener('animationcancel', unpop); }
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  }
  function buzz() { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* not supported */ } }

  // Floating "+1" over a button
  function float(el, text, bad) {
    if (calm) return;
    var r = el.getBoundingClientRect();
    var f = document.createElement('span');
    f.className = 'float' + (bad ? ' bad' : '');
    f.textContent = text;
    f.style.left = (r.left + r.width / 2 + window.scrollX) + 'px';
    f.style.top = (r.top + window.scrollY) + 'px';
    document.body.appendChild(f);
    setTimeout(function () { f.remove(); }, 800);
  }

  // Hero phone: tap a team to give it a point; the table re-sorts like the real one.
  var board = $('demo-board');
  if (board) {
    board.addEventListener('click', function (e) {
      var btn = e.target.closest('.ph-team');
      if (!btn) return;
      var n = +btn.dataset.pts + 1;
      btn.dataset.pts = n;
      btn.querySelector('em').textContent = n;
      float(btn.querySelector('em'), '+1');
      buzz();
      var items = Array.prototype.slice.call(board.children);
      // offsetTop, not getBoundingClientRect: offsetTop is the layout position and
      // ignores transforms, so a bump still scaling or a slide still running from
      // the last tap can't skew the measurement and leave rows sitting crooked.
      var was = new Map();
      items.forEach(function (li) { was.set(li, li.offsetTop); });
      // stable sort: ties keep their order, so a tap never jumps a team past an equal one
      items.sort(function (a, b) { return b.querySelector('.ph-team').dataset.pts - a.querySelector('.ph-team').dataset.pts; });
      items.forEach(function (li, i) { board.appendChild(li); li.querySelector('.ph-rank').textContent = i + 1; });
      if (!calm) {
        // FLIP: slide rows from where they were to where they are now. The slide goes
        // on `translate`, not `transform`, so it composes with the bump's
        // `transform: scale` instead of the two overwriting one another.
        items.forEach(function (li) {
          var dy = was.get(li) - li.offsetTop;
          if (!dy) return;
          li.style.transition = 'none';
          li.style.translate = '0 ' + dy + 'px';
          requestAnimationFrame(function () { requestAnimationFrame(function () { li.style.transition = ''; li.style.translate = ''; }); });
        });
      }
      pop(btn.parentNode, 'bump');
    });
  }

  // Hero phone: spin the wheel
  var spin = $('demo-spin');
  if (spin) {
    var dares = [
      'Sam: order your next drink in a French accent',
      'Hop Squad steal 2 points from Lager Legends!',
      'Sam: get a stranger to high-five you. +2',
      'Double points at the next pub',
      'Sam: swap a jacket with someone on another team',
      'Oof. Pint Pirates lose 1 point',
      'Sam: tell the bar staff a joke. +1'
    ];
    var last = -1, spinning = false;
    spin.addEventListener('click', function () {
      if (spinning) return;
      spinning = true;
      var small = spin.querySelector('small');
      small.textContent = 'Spinning…';
      pop(spin, 'spinning');
      buzz();
      setTimeout(function () {
        var i;
        do { i = Math.floor(Math.random() * dares.length); } while (i === last);
        last = i;
        small.textContent = dares[i];
        spin.querySelector('strong').textContent = 'Spin again!';
        spinning = false;
      }, calm ? 0 : 900);
    });
  }

  // Ref buttons: + and − really score
  Array.prototype.forEach.call(document.querySelectorAll('.rd-row'), function (row) {
    var em = row.querySelector('em');
    row.addEventListener('click', function (e) {
      var b = e.target.closest('.rd-btn');
      if (!b) return;
      var up = b.classList.contains('plus');
      var n = Math.max(0, +em.textContent + (up ? 1 : -1));
      em.textContent = n;
      float(em, up ? '+1' : '−1', !up);
      pop(em, 'bump');
      buzz();
    });
  });

  // Rules crawl: next pub, next rule
  var ruleBtn = $('rule-next');
  if (ruleBtn) {
    var pubs = [
      ['The Red Lion', 'Drink with your wrong hand. Slip up: −1'],
      ['The Ship', 'Talk like a pirate. Every "arr" from the ref: +1'],
      ['The Crown & Anchor', 'Accents only in here. Slip up: −1'],
      ['The Black Bull', 'No first names. Say one: −1'],
      ['The Rose & Crown', 'Fastest team to get a photo with the bar staff: +3'],
      ['The Last Orders', 'Group song. The ref picks the best team: +3']
    ];
    var at = 0;
    ruleBtn.addEventListener('click', function () {
      at = (at + 1) % pubs.length;
      $('rule-k').textContent = 'Pub ' + (at + 1) + ' of ' + pubs.length + ' · ' + pubs[at][0];
      $('rule-text').textContent = pubs[at][1];
      pop($('rule-text').parentNode, 'flip');
      buzz();
    });
  }

  // Pub golf: sips vs par 3
  var golfN = $('golf-n');
  if (golfN) {
    var sips = 3, pen = 0, PAR = 3;
    var words = { '-2': 'Eagle! Show-off.', '-1': 'Birdie! Nice.', '0': 'Par. Solid.', '1': 'Bogey. It happens.', '2': 'Double bogey. Pace yourself.' };
    function show() {
      var total = sips + pen, d = total - PAR;
      golfN.textContent = total;
      $('golf-verdict').textContent = d <= -3 ? 'Hole in one?! The ref wants to see that.' : (words[d] || 'Ouch. Have a water.');
      $('golf-verdict').className = 'golf-verdict ' + (d < 0 ? 'good' : d === 0 ? 'par' : 'bad');
      pop(golfN, 'bump');
      buzz();
    }
    $('golf-plus').addEventListener('click', function () { if (sips < 9) sips++; show(); });
    $('golf-minus').addEventListener('click', function () { if (sips > 1) sips--; show(); });
    $('golf-pen').addEventListener('click', function (e) { pen++; float(e.currentTarget, '+1', true); show(); });
  }

  // Scavenger hunt: guess the pub
  var opts = $('hunt-opts');
  if (opts) {
    var riddles = [
      ['I wear a crown but rule no land, and drop my anchor far from sand.', ['The Red Lion', 'The Crown & Anchor', 'The Ship'], 1],
      ['I roar on the sign but never bite. Find me red and set for the night.', ['The Black Bull', 'The Ship', 'The Red Lion'], 2],
      ['I sail no sea and hold no crew, yet every captain stops for a brew.', ['The Ship', 'The Rose & Crown', 'The Black Bull'], 0]
    ];
    var r = 0, done = false;
    function load() {
      $('hunt-q').textContent = riddles[r][0];
      opts.querySelectorAll('button').forEach(function (b, i) {
        b.textContent = riddles[r][1][i];
        b.dataset.ok = i === riddles[r][2] ? '1' : '0';
        b.className = 'dbtn light';
        b.disabled = false;
      });
      $('hunt-msg').textContent = '';
      $('hunt-msg').className = 'hunt-msg';
      done = false;
    }
    opts.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (done) { r = (r + 1) % riddles.length; load(); return; }
      buzz();
      if (b.dataset.ok === '1') {
        done = true;
        b.className = 'dbtn ok';
        $('hunt-msg').textContent = 'Checked in! +3 points. Tap any answer for the next riddle.';
        $('hunt-msg').className = 'hunt-msg good';
        float(b, '+3');
      } else {
        b.disabled = true;
        b.className = 'dbtn light nope';
        pop(b, 'shake');
        $('hunt-msg').textContent = 'Not this one. Try again!';
        $('hunt-msg').className = 'hunt-msg bad';
      }
    });
  }
})();
