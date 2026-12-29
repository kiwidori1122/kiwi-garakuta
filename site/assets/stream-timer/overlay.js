/* 表示ページ(OBSに貼る側)の共通処理 */
(function () {
  'use strict';
  var Q = new URLSearchParams(location.search);

  var O = window.Overlay = {};

  O.str = function (name, def) { var v = Q.get(name); return v === null ? def : v; };
  O.num = function (name, def) { var v = parseFloat(Q.get(name)); return isNaN(v) ? def : v; };
  O.bool = function (name, def) { var v = Q.get(name); if (v === null) return def; return v === '1' || v === 'true' || v === 'on'; };

  O.inOBS = !!window.obsstudio;
  O.preview = O.bool('preview', false);

  var FONTS = {
    rounded: { css: "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', 'Meiryo', sans-serif", g: 'M+PLUS+Rounded+1c:wght@500;800' },
    gothic: { css: "'Noto Sans JP', 'Hiragino Sans', 'Meiryo', sans-serif", g: 'Noto+Sans+JP:wght@500;900' },
    pop: { css: "'Kosugi Maru', 'Meiryo', sans-serif", g: 'Kosugi+Maru' },
    dot: { css: "'DotGothic16', 'MS Gothic', monospace", g: 'DotGothic16' },
    mincho: { css: "'Zen Old Mincho', 'Yu Mincho', serif", g: 'Zen+Old+Mincho:wght@700;900' },
    digital: { css: "'Orbitron', 'Noto Sans JP', sans-serif", g: 'Orbitron:wght@600;900&family=Noto+Sans+JP:wght@700' }
  };

  function outline(color, w) {
    if (!w) return 'none';
    var s = [];
    var steps = 16;
    for (var i = 0; i < steps; i++) {
      var a = (i / steps) * Math.PI * 2;
      s.push((Math.cos(a) * w).toFixed(2) + 'px ' + (Math.sin(a) * w).toFixed(2) + 'px 0 ' + color);
    }
    return s.join(',');
  }

  /* 見た目の共通設定(文字の色・フチ・大きさ・字体・背景)を反映 */
  O.applyLook = function (el, defs) {
    defs = defs || {};
    var f = FONTS[O.str('font', 'rounded')] || FONTS.rounded;
    if (f.g) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=' + f.g + '&display=swap';
      document.head.appendChild(link);
    }
    var r = document.documentElement.style;
    r.setProperty('--font', f.css);
    r.setProperty('--color', O.str('color', '#ffffff'));
    r.setProperty('--sub', O.str('sub', '#ffffff'));
    r.setProperty('--size', O.num('size', defs.size || 64) + 'px');
    r.setProperty('--outline', outline(O.str('stroke', '#2b2b2b'), O.num('strokew', 4)));
    var bg = O.str('bg', 'none');
    if (bg === 'box') {
      r.setProperty('--box-bg', hexAlpha(O.str('boxcolor', '#000000'), O.num('boxalpha', 60) / 100));
      el.classList.add('has-box');
    }
    var align = O.str('align', 'center');
    document.body.classList.add('align-' + align);
  };

  function hexAlpha(hex, a) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  O.hexAlpha = hexAlpha;

  /* 保存(OBSで開き直しても続きから) */
  O.storeKey = function (tool) { return 'stool:' + tool + ':' + O.str('id', 'default'); };
  O.load = function (key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
  O.save = function (key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} };

  O.pad = function (n) { return (n < 10 ? '0' : '') + n; };
  /* ミリ秒 → 1:02:03 / 02:03 */
  O.fmt = function (ms, mode) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    if (mode === 'hms' || (mode !== 'ms' && h > 0)) return h + ':' + O.pad(m) + ':' + O.pad(s);
    return O.pad(m + h * 60) + ':' + O.pad(s);
  };

  /* お祝いの紙吹雪 */
  O.confetti = function (colors) {
    var c = document.createElement('canvas');
    c.className = 'confetti';
    document.body.appendChild(c);
    var ctx = c.getContext('2d');
    var W = c.width = innerWidth, H = c.height = innerHeight;
    var ps = [];
    for (var i = 0; i < 140; i++) {
      ps.push({ x: Math.random() * W, y: -Math.random() * H * 0.6, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3,
        r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, w: 6 + Math.random() * 6, h: 3 + Math.random() * 4,
        c: colors[i % colors.length] });
    }
    var start = performance.now();
    (function frame(now) {
      ctx.clearRect(0, 0, W, H);
      ps.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      });
      if (now - start < 6000) requestAnimationFrame(frame); else c.remove();
    })(start);
  };
})();
