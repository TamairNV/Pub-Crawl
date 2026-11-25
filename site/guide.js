// CRAWLR guide pages: the pint that fills as you read, "pick one at random" buttons, and advent doors.
// Everything works without this script (all text is in the page); this only adds the fun bits. Nothing is sent anywhere.
(function () {
  'use strict';
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Reading progress: a pint glass at the bottom-right fills up as you scroll.
  var pint = document.querySelector('.g-pint span');
  if (pint) {
    var art = document.querySelector('.guide');
    var tick = function () {
      var r = art.getBoundingClientRect();
      var total = r.height - window.innerHeight;
      var p = total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 1;
      pint.style.transform = 'scaleY(' + p.toFixed(3) + ')';
      pint.parentNode.classList.toggle('full', p > 0.985);
    };
    window.addEventListener('scroll', tick, { passive: true });
    window.addEventListener('resize', tick);
    tick();
  }

  // <button data-pick="#list">: highlights one child of #list at random (forfeits, penalties...).
  Array.prototype.forEach.call(document.querySelectorAll('[data-pick]'), function (btn) {
    var list = document.querySelector(btn.getAttribute('data-pick'));
    if (!list) return;
    var items = Array.prototype.slice.call(list.children);
    var last = -1, busy = false;
    var out = btn.parentNode.querySelector('.pick-out');
    btn.hidden = false;
    btn.addEventListener('click', function () {
      if (busy) return;
      busy = true;
      var n = calm ? 1 : 10, i = 0, k = last;
      (function step() {
        items.forEach(function (el) { el.classList.remove('picked', 'flash'); });
        do { k = Math.floor(Math.random() * items.length); } while (k === last && items.length > 1);
        items[k].classList.add(i === n - 1 ? 'picked' : 'flash');
        if (++i < n) { setTimeout(step, 60 + i * 18); return; }
        last = k; busy = false;
        var h = items[k].querySelector('h3');
        var label = h ? h.textContent : Array.prototype.map.call(items[k].children, function (c) { return c.textContent.trim(); }).join(' · ');
        if (out) out.textContent = label.replace(/\s+/g, ' ').trim();
        try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* no vibration */ }
      })();
    });
  });

  // Advent doors (<details class="door">): "open all" / "close all" toggle.
  Array.prototype.forEach.call(document.querySelectorAll('[data-open-all]'), function (btn) {
    var box = document.querySelector(btn.getAttribute('data-open-all'));
    if (!box) return;
    btn.hidden = false;
    btn.addEventListener('click', function () {
      var doors = box.querySelectorAll('details');
      var anyShut = Array.prototype.some.call(doors, function (d) { return !d.open; });
      Array.prototype.forEach.call(doors, function (d) { d.open = anyShut; });
      btn.textContent = anyShut ? 'Close all the doors' : 'Open all 12 doors';
    });
  });

  // Tickable checklists (<ul class="checks"> of buttons)
  Array.prototype.forEach.call(document.querySelectorAll('.checks button'), function (b) {
    b.addEventListener('click', function () {
      var on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var list = b.closest('.checks');
      var all = list.querySelectorAll('button').length, done = list.querySelectorAll('button[aria-pressed="true"]').length;
      list.classList.toggle('all-done', all === done);
    });
  });
})();
