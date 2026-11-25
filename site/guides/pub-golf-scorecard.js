// Pub golf scorecard: live totals, course presets, print / print blank, saved in this browser only (nothing is sent anywhere).
(function () {
  'use strict';
  var card = document.getElementById('sc');
  if (!card) return;
  var H = 9, P = 8, KEY = 'crawlr-golf-card-v1';
  var COURSES = {
    classic: [['Half pint', 2], ['Pint', 4], ['Glass of wine', 3], ['Spirit & mixer', 3], ['Soft drink', 3],
              ['Cocktail', 3], ['Shot', 1], ['Pint', 4], ['Half pint', 2]],
    soft: [['Half of lemonade', 2], ['Pint of lime & soda', 4], ['J2O', 3], ['Cola', 3], ['Soft drink', 3],
           ['Mocktail', 3], ['Shot of juice', 1], ['Pint of anything soft', 4], ['Half of anything soft', 2]],
    blank: null
  };
  var $ = function (id) { return document.getElementById(id); };
  var fields = Array.prototype.slice.call(card.querySelectorAll('input, textarea'));
  var course = $('sc-course');

  function num(el) {
    var v = parseInt(el.value, 10);
    return isNaN(v) ? null : v;
  }
  function fmt(v) { return v === 0 ? 'E' : (v > 0 ? '+' + v : '−' + Math.abs(v)); }

  function update() {
    var par = [], parTotal = 0;
    for (var i = 0; i < H; i++) { par[i] = num($('sc-par-' + i)); parTotal += par[i] || 0; }
    $('sc-par-total').textContent = parTotal ? String(parTotal) : '';
    var best = null, rows = [];
    for (var p = 0; p < P; p++) {
      var sips = 0, pens = 0, parPlayed = 0, played = 0;
      for (var h = 0; h < H; h++) {
        var s = num($('sc-s-' + p + '-' + h)), n = num($('sc-p-' + p + '-' + h));
        if (s === null && n === null) continue;
        played++; sips += s || 0; pens += n || 0; parPlayed += par[h] || 0;
      }
      var vs = played ? sips + pens - parPlayed : null;
      $('sc-ts-' + p).textContent = played ? String(sips) : '';
      $('sc-tp-' + p).textContent = played ? String(pens) : '';
      $('sc-tt-' + p).textContent = played ? String(sips + pens) : '';
      $('sc-tv-' + p).textContent = played ? fmt(vs) : '';
      rows.push(vs);
      if (vs !== null && (best === null || vs < best)) best = vs;
    }
    var trs = card.querySelectorAll('.sc-player');
    for (var r = 0; r < trs.length; r++) trs[r].classList.toggle('sc-leader', best !== null && rows[r] === best);
  }

  function save() {
    var data = { course: course ? course.value : 'classic' };
    fields.forEach(function (el) { data[el.id] = el.value; });
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* private mode: no saving, still works */ }
  }
  function load() {
    var data = null;
    try { data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { data = null; }
    if (!data || typeof data !== 'object') return;
    fields.forEach(function (el) { if (typeof data[el.id] === 'string') el.value = data[el.id]; });
    if (course && COURSES.hasOwnProperty(data.course)) course.value = data.course;
  }

  card.addEventListener('input', function (e) {
    var el = e.target;
    if (el.inputMode === 'numeric') {
      var clean = el.value.replace(/\D+/g, '').slice(0, 2);
      if (el.classList.contains('sc-par') && clean !== '') clean = String(Math.max(1, Math.min(15, parseInt(clean, 10))));
      if (clean !== el.value) el.value = clean;
    }
    update(); save();
  });

  if (course) course.addEventListener('change', function () {
    var c = COURSES[course.value];
    for (var i = 0; i < H; i++) {
      $('sc-drink-' + i).value = c ? c[i][0] : '';
      $('sc-par-' + i).value = c ? String(c[i][1]) : '';
      if (!c) $('sc-pub-' + i).value = '';
    }
    update(); save();
  });

  $('sc-clear').addEventListener('click', function () {
    if (!window.confirm('Clear all names and scores? The course stays.')) return;
    card.querySelectorAll('.sc-name input, .sc-score input').forEach(function (el) { el.value = ''; });
    update(); save();
  });

  function endBlank() { document.body.classList.remove('sc-blank'); }
  window.addEventListener('afterprint', endBlank);
  $('sc-print').addEventListener('click', function () { endBlank(); window.print(); });
  $('sc-print-blank').addEventListener('click', function () {
    document.body.classList.add('sc-blank');
    window.print();
  });

  load();
  update();
  $('sc-tools').hidden = false;
})();
