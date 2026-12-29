/* 設定ページの共通処理: フォーム → URL を作る / プレビュー / コピー */
(function () {
  'use strict';
  var form = document.getElementById('f');
  var out = document.getElementById('url');
  var frame = document.getElementById('preview');
  var stage = document.getElementById('stage');
  var view = form.getAttribute('data-view') || 'view.html';
  var W = +form.getAttribute('data-w') || 800, H = +form.getAttribute('data-h') || 300;

  /* 同じツールを2つ使っても混ざらないよう、URLごとの番号を付ける */
  var idInput = form.querySelector('[name=id]');
  if (idInput && !idInput.value) idInput.value = Math.random().toString(36).slice(2, 8);

  function fields() { return Array.prototype.slice.call(form.querySelectorAll('[name]')); }

  function isDefault(el) {
    if (el.name === 'id') return false;
    if (el.type === 'checkbox') return el.checked === el.defaultChecked;
    if (el.type === 'radio') return true; /* radio は下で処理 */
    if (el.tagName === 'SELECT') {
      for (var i = 0; i < el.options.length; i++) if (el.options[i].defaultSelected) return el.value === el.options[i].value;
      return el.selectedIndex === 0;
    }
    return el.value === el.defaultValue;
  }

  function query(extra) {
    var q = new URLSearchParams();
    var seenRadio = {};
    fields().forEach(function (el) {
      if (el.disabled || el.closest('.hidden')) return;
      if (el.type === 'radio') {
        if (seenRadio[el.name]) return;
        seenRadio[el.name] = 1;
        var checked = form.querySelector('[name="' + el.name + '"]:checked');
        var def = form.querySelector('[name="' + el.name + '"][data-default]') || form.querySelector('[name="' + el.name + '"]');
        if (checked && checked !== def) q.set(el.name, checked.value);
        return;
      }
      if (isDefault(el)) return;
      q.set(el.name, el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value);
    });
    if (extra) for (var k in extra) q.set(k, extra[k]);
    return q.toString();
  }

  function baseUrl() {
    return location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '') + view;
  }

  /* 条件つき項目の表示切り替え: data-show="mode=down" */
  function updateVisibility() {
    form.querySelectorAll('[data-show]').forEach(function (box) {
      var ok = box.getAttribute('data-show').split('|').some(function (cond) {
        var p = cond.split('=');
        var el = form.querySelector('[name="' + p[0] + '"]:checked') || form.querySelector('[name="' + p[0] + '"]');
        if (!el) return false;
        var v = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value;
        return p[1].split(',').indexOf(v) >= 0;
      });
      box.classList.toggle('hidden', !ok);
    });
  }

  var timer = null;
  function refresh() {
    updateVisibility();
    var q = query();
    out.value = baseUrl() + (q ? '?' + q : '');
    clearTimeout(timer);
    timer = setTimeout(function () {
      frame.src = view + '?' + query({ preview: '1' });
    }, 350);
  }

  function fit() {
    var s = Math.min(1, (stage.clientWidth - 2) / W);
    frame.style.width = W + 'px';
    frame.style.height = H + 'px';
    frame.style.transform = 'scale(' + s + ')';
    stage.style.height = Math.ceil(H * s) + 'px';
  }

  /* スライダーの横に今の値を出す */
  form.querySelectorAll('input[data-unit]').forEach(function (el) {
    el.addEventListener('input', function () { el.nextElementSibling.textContent = el.value + el.getAttribute('data-unit'); });
  });
  form.addEventListener('submit', function (ev) { ev.preventDefault(); });

  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  window.addEventListener('resize', fit);

  document.getElementById('copy').addEventListener('click', function () {
    var btn = this;
    function done() { btn.textContent = 'コピーしました!'; setTimeout(function () { btn.textContent = 'URLをコピー'; }, 1800); }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(out.value).then(done, legacy);
    } else legacy();
    function legacy() { out.select(); document.execCommand('copy'); done(); }
  });

  document.querySelectorAll('[data-bg]').forEach(function (b) {
    b.addEventListener('click', function () {
      stage.className = 'stage bg-' + b.getAttribute('data-bg');
      document.querySelectorAll('[data-bg]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
  });

  var reload = document.getElementById('restart');
  if (reload) reload.addEventListener('click', function () { frame.src = view + '?' + query({ preview: '1', t: Date.now() }); });

  /* 前に作ったURLを貼ると設定を読み込める */
  var loadBtn = document.getElementById('loadbtn');
  if (loadBtn) loadBtn.addEventListener('click', function () {
    var src = document.getElementById('loadurl').value.trim();
    var i = src.indexOf('?');
    if (i < 0) { alertMsg('URLの形がちがうみたいです'); return; }
    var q = new URLSearchParams(src.slice(i + 1));
    fields().forEach(function (el) {
      if (!q.has(el.name)) return;
      var v = q.get(el.name);
      if (el.type === 'checkbox') el.checked = v === '1';
      else if (el.type === 'radio') el.checked = el.value === v;
      else el.value = v;
      if (el.type === 'range') el.dispatchEvent(new Event('input'));
    });
    alertMsg('読み込みました');
    refresh();
  });
  function alertMsg(t) { var m = document.getElementById('loadmsg'); if (m) { m.textContent = t; setTimeout(function () { m.textContent = ''; }, 2500); } }

  var dim = document.getElementById('dims');
  if (dim) dim.textContent = '幅 ' + W + ' / 高さ ' + H;

  fit();
  refresh();
})();
