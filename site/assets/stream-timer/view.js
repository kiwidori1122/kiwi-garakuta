(function () {
  'use strict';
  var O = Overlay;
  var wrap = document.getElementById('wrap');
  O.applyLook(wrap, { size: 72 });

  var mode = O.str('mode', 'up');                 /* up=経過時間 / down=残り時間(耐久) */
  var total = (O.num('h', 1) * 3600 + O.num('m', 0) * 60) * 1000;
  var trigger = O.str('start', 'show');           /* show=表示されたら / stream=OBSで配信を始めたら */
  var fmtMode = O.str('fmt', 'auto');
  var endText = O.str('end', '耐久達成!');
  var staleMs = O.num('stale', 30) * 60 * 1000;   /* この時間 表示されていなかったら次は最初から */
  var key = O.storeKey('timer');

  var label = document.getElementById('label');
  var timeEl = document.getElementById('time');
  var sub = document.getElementById('sub');
  label.textContent = O.str('label', '');
  if (!label.textContent) label.classList.add('hidden');

  /* 状態: start=始めた時刻, pausedAt=止めた時刻, lastSeen=最後に表示されていた時刻 */
  var st = O.preview ? null : O.load(key);
  var now = Date.now();
  if (!st || now - (st.lastSeen || 0) > staleMs || st.total !== total || st.mode !== mode) st = null;

  function fresh(running) {
    var t = Date.now();
    st = { mode: mode, total: total, start: running ? t : null, pausedAt: null, lastSeen: t, done: false };
    O.save(key, st);
  }

  if (!st) {
    var waitStream = trigger === 'stream' && O.inOBS && !O.preview;
    fresh(!waitStream);
    if (waitStream && window.obsstudio && obsstudio.getStatus) {
      try { obsstudio.getStatus(function (s) { if (s && s.streaming && !st.start) { fresh(true); } }); } catch (e) {}
    }
  }

  if (trigger === 'stream') {
    window.addEventListener('obsStreamingStarted', function () { fresh(true); });
  }

  function elapsed() {
    if (!st.start) return 0;
    var end = st.pausedAt || Date.now();
    return end - st.start;
  }

  var finished = false;
  function tick() {
    st.lastSeen = Date.now();
    var e = elapsed();
    var show = mode === 'down' ? total - e : e;
    timeEl.textContent = O.fmt(show, fmtMode);
    wrap.classList.toggle('paused', !!st.pausedAt);
    if (mode === 'down' && st.start && show <= 0 && !finished) {
      finished = true;
      if (endText) { sub.textContent = endText; sub.classList.remove('hidden'); }
      timeEl.classList.add('pop');
      if (O.bool('confetti', true)) O.confetti([O.str('color', '#ffffff'), '#ffd84d', '#ff7aa8', '#6fd3ff', '#8be07a']);
    }
    if (mode === 'down' && show > 0 && finished) { finished = false; sub.classList.add('hidden'); }
  }
  setInterval(tick, 250);
  setInterval(function () { if (!O.preview) O.save(key, st); }, 5000);
  tick();

  /* OBSの「対話」で操作: クリック=一時停止/再開、R=最初から、↑↓=1分ずらす */
  function togglePause() {
    if (!st.start) { fresh(true); return; }
    if (st.pausedAt) { st.start += Date.now() - st.pausedAt; st.pausedAt = null; }
    else st.pausedAt = Date.now();
    O.save(key, st);
  }
  document.addEventListener('click', togglePause);
  document.addEventListener('keydown', function (ev) {
    var k = ev.key.toLowerCase();
    if (k === ' ' || k === 'p') togglePause();
    else if (k === 'r') { fresh(true); finished = false; sub.classList.add('hidden'); }
    else if (k === 'arrowup' && st.start) { st.start -= (mode === 'down' ? -60000 : 60000); }
    else if (k === 'arrowdown' && st.start) { st.start += (mode === 'down' ? -60000 : 60000); }
    O.save(key, st);
  });
})();
