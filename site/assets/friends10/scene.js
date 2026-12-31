/* なかよし10人イラスト: 集合イラスト（1600×900）を描く */
(() => {
  'use strict';
  const F = window.Friends10;
  const FONT = '"Hiragino Maru Gothic ProN","BIZ UDPGothic","Yu Gothic UI","Hiragino Sans","Noto Sans JP",Meiryo,sans-serif';
  F.SCENES = [['sunrise', '初日の出'], ['sky', '青空'], ['night', '星空'], ['sakura', '桜'], ['pastel', 'パステル']];
  const W = 1600, H = 900;
  const THEME = {
    sunrise: { sky: ['#ff9f7d', '#ffd29a', '#fff1cf'], step: '#c9543f', stepTop: '#e8785a', floor: '#f6ddb0', ink: '#6d2430' },
    sky: { sky: ['#6cc3ee', '#b7e5f7', '#f1fbff'], step: '#4f9a5b', stepTop: '#7cc36c', floor: '#cfe9a6', ink: '#1f4d5e' },
    night: { sky: ['#1f2454', '#474a92', '#8f7fc4'], step: '#343068', stepTop: '#5a539c', floor: '#7d76b8', ink: '#29255c' },
    sakura: { sky: ['#ffc9d8', '#ffe1e8', '#fff7f3'], step: '#b9607c', stepTop: '#dd8ba2', floor: '#fbe3df', ink: '#7a2f4a' },
    pastel: { sky: ['#d9efe4', '#eef6df', '#fffbe9'], step: '#5d9a83', stepTop: '#8cc4ab', floor: '#f6eecb', ink: '#24593e' }
  };
  const star = (g, x, y, r) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? r * .32 : r; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); g.fill(); };
  const cloud = (g, x, y, s) => { g.beginPath(); for (const [dx, dy, rx, ry] of [[0, 0, 62, 25], [-46, 8, 44, 17], [48, 8, 46, 17], [10, -18, 34, 24]]) { g.moveTo(x + (dx + rx) * s, y + dy * s); g.ellipse(x + dx * s, y + dy * s, rx * s, ry * s, 0, 0, Math.PI * 2); } g.fill(); };
  const petal = (g, x, y, s, a) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, s); g.bezierCurveTo(-s, 0, -s * .6, -s, 0, -s * .6); g.bezierCurveTo(s * .6, -s, s, 0, 0, s); g.fill(); g.restore(); };

  function backdrop(g, scene, stepY) {
    const T = THEME[scene], r = F.random('scene-' + scene), sky = g.createLinearGradient(0, 0, 0, stepY);
    T.sky.forEach((c, i) => sky.addColorStop(i / 2, c)); g.fillStyle = sky; g.fillRect(0, 0, W, H);
    if (scene === 'sunrise') {
      const cx = W / 2, cy = 330; g.save(); g.globalAlpha = .28; g.fillStyle = '#fff6d8';
      for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 1200, cy + Math.sin(a) * 1200); g.lineTo(cx + Math.cos(a + .13) * 1200, cy + Math.sin(a + .13) * 1200); g.fill(); } g.restore();
      g.fillStyle = '#f0574a'; g.beginPath(); g.arc(cx, cy, 190, 0, 7); g.fill();
      g.fillStyle = '#8f7fb4'; g.beginPath(); g.moveTo(880, stepY); g.quadraticCurveTo(1190, 330, 1230, 210); g.lineTo(1330, 210); g.quadraticCurveTo(1380, 330, 1680, stepY); g.fill();
      g.fillStyle = '#fffaf2'; g.beginPath(); g.moveTo(1230, 210); g.lineTo(1330, 210); g.quadraticCurveTo(1346, 254, 1370, 290); g.lineTo(1336, 272); g.lineTo(1312, 300); g.lineTo(1282, 270); g.lineTo(1250, 302); g.lineTo(1228, 274); g.lineTo(1192, 292); g.quadraticCurveTo(1218, 250, 1230, 210); g.fill();
      g.fillStyle = '#fffaf0d9'; cloud(g, 180, 250, 1.4); cloud(g, 1500, 330, 1.2); cloud(g, 520, 170, .8);
    } else if (scene === 'sky') { g.fillStyle = '#ffffffe6'; cloud(g, 190, 190, 1.7); cloud(g, 1380, 160, 1.9); cloud(g, 800, 270, 1.3); cloud(g, 520, 130, .8); g.fillStyle = '#a9d889'; g.beginPath(); g.ellipse(300, stepY + 60, 560, 190, 0, 0, 7); g.ellipse(1300, stepY + 60, 620, 220, 0, 0, 7); g.fill(); }
    else if (scene === 'night') { g.fillStyle = '#fff7c9'; for (let i = 0; i < 70; i++) star(g, r() * W, r() * stepY, 3 + r() * 9); g.fillStyle = '#ffe9a0'; g.beginPath(); g.arc(1430, 150, 70, -1.9, 2.5); g.quadraticCurveTo(1452, 160, 1408, 84); g.fill(); }
    else if (scene === 'sakura') { g.fillStyle = '#ffb3c8'; for (let i = 0; i < 26; i++) { const left = i % 2; g.globalAlpha = .75; g.beginPath(); g.arc(left ? r() * 330 : W - r() * 330, r() * 210, 50 + r() * 45, 0, 7); g.fill(); } g.globalAlpha = 1; g.fillStyle = '#ff9db8'; for (let i = 0; i < 60; i++) petal(g, r() * W, r() * H, 7 + r() * 7, r() * 6); }
    else { for (let i = 0; i < 34; i++) { g.fillStyle = ['#ffd7dc', '#ffe9a8', '#c9e6ef', '#cfe6b4'][i % 4]; g.beginPath(); g.arc(r() * W, r() * stepY, 10 + r() * 34, 0, 7); g.fill(); } }
    g.fillStyle = T.stepTop; g.fillRect(0, stepY - 18, W, 18); g.fillStyle = T.step; g.fillRect(0, stepY, W, 170);
    const floorY = stepY + 170; g.fillStyle = T.floor; g.fillRect(0, floorY, W, H - floorY); g.fillStyle = '#00000014'; g.fillRect(0, floorY, W, 10);
  }

  const fit = (g, text, max) => { if (g.measureText(text).width <= max) return text; const chars = Array.from(text); while (chars.length > 1 && g.measureText(chars.join('') + '…').width > max) chars.pop(); return chars.join('') + '…'; };
  F.fitText = fit;
  function plate(g, T, person, cx, cy, width, opt) {
    const name = opt.names === 'none' ? '' : opt.names === 'handle' && person.handle ? '@' + person.handle : person.name || (person.handle ? '@' + person.handle : '');
    const count = opt.counts && person.total ? `${person.total}回` : '';
    if (!name && !count && !(opt.ranks && person.rank)) return;
    let size = 25; g.font = `800 ${size}px ${FONT}`;
    const badge = opt.ranks && person.rank ? 42 : 0; let room = width - badge - 28; 
    const label = [name, count].filter(Boolean).join('  ');
    while (size > 18 && g.measureText(label).width > room) g.font = `800 ${--size}px ${FONT}`;
    const shown = label ? (count && name ? fit(g, name, room - g.measureText('  ' + count).width) + '  ' + count : fit(g, label, room)) : '';
    const w = badge + (shown ? g.measureText(shown).width + 28 : 0), x = cx - w / 2;
    g.fillStyle = '#fffdf7'; g.beginPath(); g.roundRect(x, cy - 21, w, 42, 21); g.fill(); g.strokeStyle = T.ink; g.lineWidth = 3; g.stroke();
    if (badge) { g.fillStyle = person.rank === 1 ? '#f0b62f' : person.rank === 2 ? '#a7b3c0' : person.rank === 3 ? '#d08a55' : T.ink; g.beginPath(); g.arc(x + 21, cy, 21, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.textAlign = 'center'; const keep = g.font; g.font = `900 ${person.rank > 9 ? 20 : 24}px ${FONT}`; g.fillText(person.rank, x + 21, cy + 1); g.font = keep; }
    if (shown) { g.fillStyle = '#33282f'; g.textAlign = 'left'; g.fillText(shown, x + badge + 14, cy + 1); }
  }

  /* people: 順位の順。me: 自分（まん中に立つ。null なら省く） */
  F.drawScene = (canvas, people, me, opt) => {
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d'), T = THEME[opt.scene] || THEME.sunrise, total = people.length + (me ? 1 : 0);
    const title = (opt.title || '').trim(), two = total > 5;
    const stepY = two ? 440 : 700;
    backdrop(g, opt.scene in THEME ? opt.scene : 'sunrise', stepY);
    g.textBaseline = 'middle';
    const centerOut = list => { const out = []; list.forEach((p, i) => i % 2 ? out.push(p) : out.unshift(p)); return out; };
    const frontCount = two ? Math.floor(total / 2) : total;
    const front = me ? centerOut([me, ...people.slice(0, frontCount - 1)]) : centerOut(people.slice(0, frontCount));
    const back = centerOut(people.slice(me ? frontCount - 1 : frontCount));
    const row = (list, foot, scale, labelY) => {
      const gap = Math.min(1520 / list.length, 330), start = W / 2 - gap * (list.length - 1) / 2;
      list.forEach((p, i) => { const s = scale * (p.rank === 1 || p === me ? 1.06 : 1); F.drawCharacter(g, p.look, start + gap * i, foot - F.HEIGHT.foot * s, s, i >= list.length / 2, opt.icons ? p.icon : null); });
      return () => list.forEach((p, i) => plate(g, T, p, start + gap * i, labelY, gap - 14, opt));
    };
    if (two) { const labels = row(back, stepY - 8, .8, stepY + 25), frontLabels = row(front, 848, .88, 868); labels(); frontLabels(); }
    else row(front, 716, 1.35, 762)();
    if (title) {
      let size = 54; do g.font = `900 ${size}px ${FONT}`; while (g.measureText(title).width > 1360 && --size > 24);
      const shown = fit(g, title, 1400), y = two ? 48 : 84; g.textAlign = 'center'; g.lineJoin = 'round'; g.strokeStyle = '#fffdf7'; g.lineWidth = 14; g.strokeText(shown, W / 2, y); g.fillStyle = T.ink; g.fillText(shown, W / 2, y);
    }
  };
})();
