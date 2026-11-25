// Pub golf rules: "play a hole" mini game. Nothing is sent anywhere.
(function () {
  'use strict';
  var box = document.getElementById('hole-game');
  if (!box) return;
  var course = [['Half pint', 2], ['Pint', 4], ['Glass of wine', 3], ['Spirit and mixer', 3], ['Soft drink', 3], ['Cocktail', 3], ['Shot', 1], ['Pint of your choice', 4], ['Half pint', 2]];
  var sel = document.getElementById('hg-hole');
  course.forEach(function (c, i) {
    var o = document.createElement('option');
    o.value = i; o.textContent = (i + 1) + ' · ' + c[0];
    sel.appendChild(o);
  });
  var par = 2, sips = 2;
  var lines = {
    '-3': 'Albatross! Nobody believes you.', '-2': 'Eagle! Steady on.', '-1': 'Birdie! Lovely stuff.',
    '0': 'Par. Textbook.', '1': 'Bogey. Happens to the best.', '2': 'Double bogey. The ref sighs.',
    '3': 'Triple bogey. Maybe pick up next time (par +2).'
  };
  function pens() {
    var t = 0;
    box.querySelectorAll('.hg-pen[aria-pressed="true"]').forEach(function (b) { t += +b.dataset.v; });
    return Math.min(3, t); // max +3 in penalties a hole
  }
  function show() {
    var p = pens(), strokes = sips + p, d = strokes - par;
    document.getElementById('hg-n').textContent = sips;
    document.getElementById('hg-par').textContent = 'Par ' + par;
    var msg = sips === 1 && par > 1 ? 'Hole in one? Only on the shot hole. Scored as par: ' + par + '.' : (lines[String(d)] || (d < 0 ? 'Suspiciously good.' : 'Ouch. Have a water.'));
    if (sips === 1 && par > 1) { strokes = par + p; d = p; }
    var out = document.getElementById('hg-out');
    out.innerHTML = '<b>' + strokes + ' stroke' + (strokes === 1 ? '' : 's') + '</b> · ' + (d > 0 ? '+' + d : d === 0 ? 'E' : d) + ' · ' + msg + (p === 3 ? ' (penalties capped at +3)' : '');
    out.className = 'hg-out ' + (d < 0 ? 'good' : d === 0 ? 'par' : 'bad');
  }
  sel.addEventListener('change', function () { par = course[+sel.value][1]; sips = par; show(); });
  document.getElementById('hg-plus').addEventListener('click', function () { if (sips < 12) sips++; show(); });
  document.getElementById('hg-minus').addEventListener('click', function () { if (sips > 1) sips--; show(); });
  box.querySelectorAll('.hg-pen').forEach(function (b) {
    b.addEventListener('click', function () { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); show(); });
  });
  box.hidden = false;
  show();
})();
