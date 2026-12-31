/* なかよし10人イラスト: キャラクターを canvas に描く。外部の画像や生成AIは使わない。 */
(() => {
  'use strict';
  const F = window.Friends10 = window.Friends10 || {};
  const LINE = 5;

  F.HAIR = [['short', 'ショート'], ['bob', 'ボブ'], ['long', 'ロング'], ['wavy', 'ゆるふわ'], ['twin', 'ツインテール'], ['side', 'サイドテール'], ['bun', 'おだんご'], ['spiky', 'つんつん'], ['wolf', 'ウルフ']];
  F.BANGS = [['notch', 'ふつう'], ['sweep', '流し前髪'], ['center', 'センター分け'], ['blunt', 'ぱっつん'], ['mess', 'ばらばら'], ['oneeye', '片目かくれ']];
  F.EARS = [['none', 'なし'], ['cat', 'ねこ'], ['dog', 'いぬ'], ['fox', 'きつね'], ['wolf', 'おおかみ'], ['rabbit', 'うさぎ'], ['bear', 'くま'], ['oni', '鬼の角'], ['devil', '悪魔の角'], ['dragon', '竜の角'], ['halo', '天使の輪'], ['bird', 'ぴょこ羽根']];
  F.ACCS = [['none', 'なし'], ['glasses', 'メガネ'], ['headphone', 'ヘッドホン'], ['ribbon', 'リボン'], ['flower', '花かざり'], ['crown', '王冠'], ['beret', 'ベレー帽'], ['cap', 'キャップ'], ['pin', 'ヘアピン'], ['eyepatch', '眼帯']];
  F.OUTFITS = [['hoodie', 'パーカー'], ['sailor', 'セーラー'], ['suit', 'スーツ'], ['dress', 'ワンピース'], ['kimono', '着物'], ['tee', 'Tシャツ']];
  F.FACES = [['smile', 'にっこり'], ['open', 'わーい'], ['cat', 'ねこ口'], ['wink', 'ウインク'], ['happy', 'きゅっ'], ['sleepy', 'ねむい'], ['smug', 'どやっ']];
  F.POSES = [['down', 'ふつう'], ['wave', '手をふる'], ['both', 'ばんざい'], ['hip', '腰に手']];
  F.SKINS = ['#ffe6d8', '#ffdcc6', '#f3c4a2', '#c98f68'];
  F.HAIR_COLORS = ['#4a3b3f', '#7a4b35', '#b9794a', '#f0cf7a', '#f7f0e6', '#f5a3b8', '#e4687c', '#a988e0', '#7f9cf0', '#7cc8e8', '#7fd0ae', '#a9c95f', '#f29a5c', '#8f98a8', '#38456e'];
  F.EYE_COLORS = ['#7a4a32', '#c7772c', '#d64d62', '#a45bd0', '#4d73d9', '#2f9fc4', '#2f9d78', '#83a52c', '#5b6172'];
  F.WEAR_COLORS = ['#e9677a', '#f2a24b', '#f3cf55', '#8fc46a', '#4fb3a5', '#5b9be0', '#7c7bd8', '#c07bd0', '#f29dbb', '#3f4a63', '#f4efe6'];

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
  const lum = c => { const [r, g, b] = rgb(c); return (r * .3 + g * .59 + b * .11) / 255; };
  const shade = c => mix(c, '#4b2a6b', .24);
  const light = c => mix(c, '#ffffff', .45);
  const ink = c => mix(c, '#2b1a2e', lum(c) > .45 ? .68 : .6);
  F.color = { rgb, hex, mix, lum };

  /* 名前やIDから、いつも同じ見た目を決めるための乱数 */
  F.random = seed => {
    let h = 2166136261;
    for (const ch of String(seed)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return () => { h = Math.imul(h ^ h >>> 15, 2246822519) + 0x6d2b79f5 | 0; let t = h ^ h >>> 13; t = Math.imul(t, 3266489917); return ((t ^ t >>> 16) >>> 0) / 4294967296; };
  };

  /* 表示名の言葉や絵文字から、それっぽい特徴をつける */
  const HINTS = [
    [/猫|ねこ|ネコ|にゃ|ニャ|cat|neko|🐱|🐈|😺/i, { ears: 'cat' }], [/犬|いぬ|イヌ|わん|ワン|dog|inu|🐶|🐕/i, { ears: 'dog' }],
    [/狐|きつね|キツネ|こん(?!に|ば)|fox|🦊/i, { ears: 'fox' }], [/狼|おおかみ|オオカミ|ウルフ|wolf|🐺/i, { ears: 'wolf' }],
    [/兎|うさ|ウサ|rabbit|usagi|bunny|🐰|🐇/i, { ears: 'rabbit' }], [/熊|くま|クマ|bear|kuma|🐻/i, { ears: 'bear' }],
    [/鬼|おに|オニ|👹/i, { ears: 'oni' }], [/悪魔|魔王|デビル|サキュ|devil|demon|😈|👿/i, { ears: 'devil' }],
    [/竜|龍|ドラゴン|dragon|🐉|🐲/i, { ears: 'dragon' }], [/天使|エンジェル|angel|👼|😇/i, { ears: 'halo' }],
    [/鳥|とり|トリ|bird|tori|キウイ|きうい|kiwi|🐤|🐥|🐦|🥝|🐧/i, { ears: 'bird' }],
    [/姫|ひめ|王子|王|👑|queen|king|princess/i, { acc: 'crown' }], [/花|桜|さくら|サクラ|🌸|🌷|🌹|🌻|🌺|💐/i, { acc: 'flower' }],
    [/眼鏡|メガネ|めがね|👓|🤓/i, { acc: 'glasses' }], [/🎧|音|歌|music|dj|DJ/i, { acc: 'headphone' }], [/🎀|りぼん|リボン/i, { acc: 'ribbon' }],
    [/🎨|絵師|イラスト/i, { acc: 'beret' }],
    [/赤|紅|🍎|🍓|❤|🔥/i, { hairColor: '#e4687c' }], [/青|蒼|碧|💙|🌊/i, { hairColor: '#7f9cf0' }], [/緑|💚|🍀|🌿|🥝|きうい/i, { hairColor: '#a9c95f' }],
    [/黄|金|💛|⭐|🌟|🍋/i, { hairColor: '#f0cf7a' }], [/紫|💜|🍇|菫/i, { hairColor: '#a988e0' }], [/桃|もも|🍑|💗|💕|🌸|桜/i, { hairColor: '#f5a3b8' }],
    [/黒|🖤|夜|闇|🌙/i, { hairColor: '#4a3b3f' }], [/白|雪|❄|🤍/i, { hairColor: '#f7f0e6' }]
  ];
  F.makeLook = (seed, name = '') => {
    const r = F.random(seed), pick = list => { const v = list[Math.floor(r() * list.length)]; return Array.isArray(v) ? v[0] : v; };
    const look = {
      hair: pick(F.HAIR), bangs: pick(F.BANGS.slice(0, 5)), hairColor: pick(F.HAIR_COLORS), eyeColor: pick(F.EYE_COLORS), skin: F.SKINS[r() < .75 ? 0 : 1],
      ears: r() < .35 ? pick(F.EARS.slice(1)) : 'none', acc: r() < .5 ? pick(F.ACCS.slice(1, 9)) : 'none',
      outfit: pick(F.OUTFITS), wearColor: pick(F.WEAR_COLORS), face: pick(F.FACES), pose: pick(F.POSES)
    };
    for (const [pattern, change] of HINTS) if (pattern.test(name)) Object.assign(look, change);
    if (['beret', 'cap', 'crown'].includes(look.acc) && look.ears !== 'none') look.acc = 'none';
    return look;
  };

  /* ---- 描画。頭の中心が (0,0)、足元が y=232 ---- */
  F.HEIGHT = { top: -165, foot: 232 };

  F.drawCharacter = (g, look, x, y, scale, flip = false, icon = null) => {
    g.save();
    g.translate(x, y); g.scale(flip ? -scale : scale, scale);
    g.lineJoin = 'round'; g.lineCap = 'round';
    const H = look.hairColor, Hs = shade(H), Hi = ink(H), W = look.wearColor, Ws = shade(W), Wi = ink(W), S = look.skin, Ss = mix(S, '#e07a72', .28), Si = mix(S, '#5a2a30', .68);
    const shape = (draw, fill, line, width = LINE) => { g.beginPath(); draw(); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = width; g.stroke(); } };
    const inside = (draw, paint) => { g.save(); g.beginPath(); draw(); g.clip(); paint(); g.restore(); };
    const oval = (cx, cy, rx, ry, a = 0) => { g.moveTo(cx + rx * Math.cos(a), cy + rx * Math.sin(a)); g.ellipse(cx, cy, rx, ry, a, 0, Math.PI * 2); };
    const poly = pts => { g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); };
    const mirror = draw => { draw(1); g.save(); g.scale(-1, 1); draw(-1); g.restore(); };
    const limb = (pts, width, fill, line) => {
      const path = () => { g.moveTo(pts[0], pts[1]); if (pts.length === 6) g.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]); else g.lineTo(pts[2], pts[3]); };
      shape(path, null, line, width + LINE * 2); shape(path, null, fill, width);
    };
    const lock = (pts, fill = H, line = Hi) => shape(() => { g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 4) g.quadraticCurveTo(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]); g.closePath(); }, fill, line);

    /* 足もとの影 */
    g.save(); g.globalAlpha = .16; shape(() => oval(0, 230, 62, 10), '#2b1a2e'); g.restore();

    if (!icon) {
    /* 後ろの飾り */
    if (look.ears === 'halo') mirror(() => { shape(() => { g.moveTo(26, 112); g.bezierCurveTo(60, 70, 112, 62, 122, 84); g.bezierCurveTo(126, 100, 114, 106, 112, 108); g.bezierCurveTo(114, 124, 96, 128, 92, 126); g.bezierCurveTo(86, 142, 50, 146, 26, 132); }, '#ffffff', '#a9a4bd'); });
    if (look.ears === 'devil') mirror(() => shape(() => { g.moveTo(24, 118); g.lineTo(76, 82); g.lineTo(118, 78); g.quadraticCurveTo(104, 100, 108, 122); g.quadraticCurveTo(90, 112, 80, 130); g.quadraticCurveTo(62, 118, 26, 138); }, '#5b4666', '#33243d'));
    if (look.ears === 'dragon') { limb([30, 170, 92, 200, 108, 150], 17, '#8cc0a4', '#3a6657'); shape(() => poly([96, 154, 110, 122, 122, 156]), '#f2d27a', '#3a6657'); }
    const TAILS = { cat: [30, 178, 100, 190, 92, 126], dog: [32, 176, 84, 184, 86, 146], fox: [34, 178, 98, 196, 100, 138], wolf: [34, 180, 94, 206, 106, 164] };
    if (TAILS[look.ears]) { const w = { cat: 13, dog: 24, fox: 34, wolf: 30 }[look.ears]; limb(TAILS[look.ears], w, H, Hi); if (look.ears === 'fox') { const [,,,, tx, ty] = TAILS.fox; shape(() => { g.arc(tx, ty, w / 2, Math.PI * .95, Math.PI * 2.02); g.lineTo(tx + 9, ty + 10); g.lineTo(tx, ty + 3); g.lineTo(tx - 9, ty + 11); g.closePath(); }, '#fff6e8'); } }

    /* 後ろ髪 */
    const back = Hs;
    const cap = (w, bottom) => { g.moveTo(-w, 0); g.bezierCurveTo(-w, -140, w, -140, w, 0); g.lineTo(w, bottom); };
    switch (look.hair) {
      case 'bob': shape(() => { cap(100, 38); g.bezierCurveTo(104, 88, 70, 92, 52, 84); g.lineTo(-52, 84); g.bezierCurveTo(-70, 92, -104, 88, -100, 38); g.closePath(); }, back, Hi); break;
      case 'long': shape(() => { cap(99, 60); g.bezierCurveTo(108, 130, 112, 160, 100, 192); g.quadraticCurveTo(80, 180, 66, 196); g.quadraticCurveTo(0, 176, -66, 196); g.quadraticCurveTo(-80, 180, -100, 192); g.bezierCurveTo(-112, 160, -108, 130, -99, 60); g.closePath(); }, back, Hi); break;
      case 'wavy': shape(() => { cap(100, 20); g.bezierCurveTo(134, 40, 104, 70, 122, 92); g.bezierCurveTo(138, 118, 108, 130, 112, 146); g.bezierCurveTo(108, 172, 76, 168, 70, 156); g.lineTo(-70, 156); g.bezierCurveTo(-76, 168, -108, 172, -112, 146); g.bezierCurveTo(-108, 130, -138, 118, -122, 92); g.bezierCurveTo(-104, 70, -134, 40, -100, 20); g.closePath(); }, back, Hi); break;
      case 'spiky': shape(() => poly([-96, 30, -124, 22, -106, -8, -134, -30, -104, -48, -118, -84, -80, -82, -78, -122, -42, -104, -22, -140, 6, -110, 38, -136, 46, -104, 86, -118, 82, -80, 120, -78, 104, -44, 134, -24, 106, -6, 122, 26, 94, 34, 60, 66, -60, 66]), back, Hi); break;
      case 'wolf': shape(() => { cap(97, 30); g.lineTo(112, 62); g.lineTo(88, 60); g.lineTo(98, 104); g.lineTo(66, 88); g.lineTo(58, 122); g.lineTo(34, 96); g.lineTo(-34, 96); g.lineTo(-58, 122); g.lineTo(-66, 88); g.lineTo(-98, 104); g.lineTo(-88, 60); g.lineTo(-112, 62); g.lineTo(-97, 30); g.closePath(); }, back, Hi); break;
      default: shape(() => { cap(95, 24); g.bezierCurveTo(94, 62, 66, 72, 48, 70); g.lineTo(-48, 70); g.bezierCurveTo(-66, 72, -94, 62, -95, 24); g.closePath(); }, back, Hi);
    }
    const tail = () => { lock([78, -52, 150, -66, 142, 20, 140, 74, 116, 112, 118, 82, 104, 62, 82, 20, 92, -8, 92, -30, 78, -52]); g.save(); g.globalAlpha = .5; shape(() => { g.moveTo(118, -30); g.quadraticCurveTo(132, 14, 118, 62); }, null, Hs, 6); g.restore(); shape(() => oval(84, -44, 13, 13), W, Wi); };
    if (look.hair === 'twin') mirror(tail);
    if (look.hair === 'side') tail();
    if (look.hair === 'bun') mirror(() => { shape(() => oval(66, -92, 32, 30), H, Hi); shape(() => { g.moveTo(52, -100); g.quadraticCurveTo(66, -116, 82, -98); g.moveTo(60, -86); g.quadraticCurveTo(70, -98, 80, -84); }, null, Hs, 5); });

    }

    /* からだ */
    const shoe = mix(W, '#3b2b3a', .72), legs = look.outfit === 'suit' ? '#4a5068' : look.outfit === 'tee' ? '#5d7396' : null;
    if (look.outfit !== 'kimono') mirror(() => {
      limb([20, 168, 20, 212], 21, legs || S, legs ? ink(legs) : Si);
      if (!legs) limb([20, 200, 20, 212], 21, '#ffffff', Si);
      shape(() => { g.moveTo(7, 228); g.quadraticCurveTo(4, 208, 20, 208); g.quadraticCurveTo(40, 208, 38, 228); g.closePath(); }, shoe, ink(shoe));
    });
    const wide = look.outfit === 'kimono', sleeve = look.outfit === 'suit' ? '#4a5068' : look.outfit === 'sailor' ? '#fbfaf6' : W, sleeveInk = look.outfit === 'suit' ? '#262b3d' : look.outfit === 'sailor' ? '#5c6280' : Wi;
    const arm = kind => {
      const p = { down: [38, 98, 58, 122, 56, 150], wave: [38, 98, 88, 112, 98, 66], hip: [38, 98, 84, 120, 48, 142] }[kind], [,, , , hx, hy] = p;
      if (look.outfit === 'tee' || look.outfit === 'dress') { limb(p, 17, S, Si); shape(() => oval(hx, hy, 12, 12), S, Si); limb([38, 98, kind === 'wave' ? 60 : 50, kind === 'wave' ? 103 : 114], 24, sleeve, sleeveInk); }
      else {
        shape(() => oval(hx + (kind === 'down' ? 0 : kind === 'wave' ? 3 : -4), hy + (kind === 'down' ? 12 : kind === 'wave' ? -13 : 5), 12, 12), S, Si);
        if (wide && kind !== 'hip') shape(() => { if (kind === 'down') poly([42, 92, 74, 140, 68, 176, 34, 166, 34, 120]); else poly([38, 90, 84, 66, 112, 64, 122, 112, 76, 128, 40, 116]); }, W, Wi);
        else limb(p, 22, sleeve, sleeveInk);
      }
    };
    const arms = { down: ['down', 'down'], wave: ['wave', 'down'], both: ['wave', 'wave'], hip: ['hip', 'down'] }[look.pose] || ['down', 'down'];
    let side = 0; mirror(() => { const k = arms[side++]; if (k !== 'hip') arm(k); });

    const torso = (hem, bottom) => () => { g.moveTo(-30, 80); g.quadraticCurveTo(-48, 86, -46, 108); g.lineTo(-hem, bottom); g.quadraticCurveTo(0, bottom + 10, hem, bottom); g.lineTo(46, 108); g.quadraticCurveTo(48, 86, 30, 80); g.closePath(); };
    const shadeBody = path => inside(path, () => { g.globalAlpha = .28; shape(() => oval(0, 70, 74, 34), '#4b2a6b'); });
    if (look.outfit === 'hoodie') {
      const skirt = mix(W, '#2f2a44', .62), t = torso(48, 172);
      shape(() => poly([-46, 160, 46, 160, 54, 188, -54, 188]), skirt, ink(skirt)); shape(t, W, Wi);
      shape(() => { g.moveTo(-26, 148); g.lineTo(26, 148); g.lineTo(33, 170); g.lineTo(-33, 170); g.closePath(); }, Ws, Wi, 4);
      shadeBody(t); shape(() => { g.moveTo(-44, 90); g.quadraticCurveTo(0, 124, 44, 90); g.quadraticCurveTo(30, 70, 0, 72); g.quadraticCurveTo(-30, 70, -44, 90); }, light(W), Wi);
      shape(() => { g.moveTo(-13, 104); g.lineTo(-14, 128); g.moveTo(13, 104); g.lineTo(14, 126); }, null, '#fffdf6', 5);
    } else if (look.outfit === 'sailor') {
      const t = torso(46, 156); shape(() => poly([-44, 150, 44, 150, 62, 190, -62, 190]), W, Wi);
      shape(() => { for (const v of [-24, 0, 24]) { g.moveTo(v * .8, 158); g.lineTo(v * 1.3, 186); } }, null, Ws, 4);
      shape(t, '#fbfaf6', '#5c6280'); shadeBody(t); shape(() => poly([-44, 86, -20, 78, 20, 78, 44, 86, 34, 112, 4, 126, -4, 126, -34, 112]), W, Wi);
      shape(() => poly([-15, 80, 15, 80, 0, 112]), S); shape(() => poly([0, 122, -26, 112, -24, 138]), '#e9677a', '#7d2f42', 4); shape(() => poly([0, 122, 26, 112, 24, 138]), '#e9677a', '#7d2f42', 4); shape(() => oval(0, 123, 7, 7), '#e9677a', '#7d2f42', 4);
    } else if (look.outfit === 'suit') {
      const t = torso(47, 176); shape(t, '#4a5068', '#262b3d'); shadeBody(t); shape(() => poly([-20, 78, 20, 78, 0, 138]), '#ffffff'); shape(() => poly([-7, 92, 7, 92, 10, 126, 0, 138, -10, 126]), W, Wi, 4);
      mirror(() => shape(() => poly([20, 78, 34, 88, 26, 112, 2, 142]), '#5d6480', '#262b3d', 4)); shape(() => { oval(0, 156, 3, 3); }, '#f3cf55');
    } else if (look.outfit === 'dress') {
      const t = () => { g.moveTo(-28, 80); g.quadraticCurveTo(-46, 88, -38, 118); g.quadraticCurveTo(-50, 160, -70, 186); for (let i = 0; i < 5; i++) g.quadraticCurveTo(-56 + i * 28, 202, -42 + i * 28, 187); g.quadraticCurveTo(50, 160, 38, 118); g.quadraticCurveTo(46, 88, 28, 80); g.closePath(); };
      shape(t, W, Wi); inside(t, () => { g.globalAlpha = .5; shape(() => { g.moveTo(-20, 126); g.lineTo(-32, 184); g.moveTo(4, 126); g.lineTo(4, 190); g.moveTo(24, 126); g.lineTo(36, 184); }, null, Ws, 6); }); shadeBody(t);
      shape(() => poly([-39, 114, 39, 114, 40, 127, -40, 127]), light(W), Wi, 4); mirror(() => shape(() => { g.moveTo(0, 86); g.quadraticCurveTo(24, 76, 34, 92); g.quadraticCurveTo(20, 108, 0, 98); g.closePath(); }, '#fffdf6', Wi, 4));
    } else if (look.outfit === 'kimono') {
      const t = torso(44, 214), obi = lum(W) > .6 ? '#b8465c' : '#f3cf55'; mirror(() => shape(() => oval(17, 224, 15, 8), '#fffdf6', '#6b4b45', 4));
      shape(t, W, Wi); inside(t, () => { g.globalAlpha = .75; for (const [fx, fy, fr] of [[-26, 194, 9], [24, 176, 8], [14, 206, 6], [-30, 166, 5]]) { for (let i = 0; i < 5; i++) { const a = i * Math.PI * .4 - Math.PI / 2; shape(() => oval(fx + Math.cos(a) * fr * .8, fy + Math.sin(a) * fr * .8, fr * .6, fr * .6), light(W)); } shape(() => oval(fx, fy, fr * .4, fr * .4), '#f3cf55'); } });
      shadeBody(t); shape(() => poly([-24, 78, 24, 78, 6, 118]), S); shape(() => { g.moveTo(26, 80); g.lineTo(-12, 128); }, null, Wi, 15); shape(() => { g.moveTo(26, 80); g.lineTo(-12, 128); }, null, '#fffdf6', 8); shape(() => { g.moveTo(-26, 80); g.lineTo(14, 128); }, null, Wi, 15); shape(() => { g.moveTo(-26, 80); g.lineTo(14, 128); }, null, '#fffdf6', 8);
      shape(() => poly([-46, 126, 46, 126, 45, 156, -45, 156]), obi, ink(obi)); shape(() => { g.moveTo(-45, 141); g.lineTo(45, 141); }, null, ink(obi), 4);
    } else {
      const t = torso(47, 176); shape(t, W, Wi); shadeBody(t); shape(() => { g.moveTo(-18, 80); g.quadraticCurveTo(0, 102, 18, 80); }, S, Wi, 4);
      shape(() => { for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? 8 : 18; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, 136 + Math.sin(a) * q); } g.closePath(); }, lum(W) > .8 ? '#e9677a' : '#fffdf6');
    }
    side = 0; mirror(() => { const k = arms[side++]; if (k === 'hip') arm(k); });

    /* アイコンをそのまま顔にする */
    if (icon) {
      const R = 104, cy = -22;
      shape(() => oval(0, cy, R + 9, R + 9), '#fffdf7', ink(W));
      g.save(); g.beginPath(); g.arc(0, cy, R, 0, Math.PI * 2); g.clip(); if (flip) g.scale(-1, 1); g.imageSmoothingQuality = 'high'; g.drawImage(icon, -R, cy - R, R * 2, R * 2); g.restore();
      g.restore(); return;
    }

    /* 顔 */
    mirror(() => shape(() => oval(82, 16, 11, 15), S, Si));
    const face = () => { g.moveTo(-83, -8); g.bezierCurveTo(-84, 44, -48, 80, 0, 80); g.bezierCurveTo(48, 80, 84, 44, 83, -8); g.bezierCurveTo(84, -98, -84, -98, -83, -8); g.closePath(); };
    shape(face, S, Si); inside(face, () => { shape(() => { g.rect(-90, -100, 180, 84); }, Ss); });
    g.save(); g.globalAlpha = .5; mirror(() => shape(() => oval(55, 43, 14, 8), '#ff8f8f')); g.restore();

    const E = look.eyeColor, lash = mix(ink(H), '#2b1a2e', .55);
    const eyeOpen = droop => {
      const e = () => oval(38, 18, 16, 22);
      shape(e, '#ffffff'); inside(e, () => {
        const grad = g.createLinearGradient(0, -2, 0, 42); grad.addColorStop(0, mix(E, '#20132b', .55)); grad.addColorStop(.55, E); grad.addColorStop(1, mix(E, '#ffffff', .55));
        shape(() => oval(37, 20, 14.5, 20), grad); shape(() => oval(37, 19, 6, 9), mix(E, '#20132b', .75));
        if (droop) { shape(() => g.rect(10, -10, 60, 25), S); }
      });
      shape(() => oval(31.5, droop ? 22 : 10, 5.5, droop ? 5 : 7), '#ffffff'); shape(() => oval(44, 30, 3, 3.6), '#ffffff');
      if (droop) shape(() => { g.moveTo(20, 17); g.quadraticCurveTo(38, 11, 57, 17); }, null, lash, 7);
      else shape(() => { g.moveTo(20, 10); g.quadraticCurveTo(26, -7, 41, -6); g.quadraticCurveTo(54, -4, 59, 9); g.moveTo(54, 2); g.lineTo(62, -1); }, null, lash, 6.5);
    };
    const eyeArc = () => shape(() => { g.moveTo(21, 24); g.quadraticCurveTo(38, 2, 56, 24); }, null, lash, 7);
    const eyeKyu = () => shape(() => { g.moveTo(54, 6); g.lineTo(25, 18); g.lineTo(54, 30); }, null, lash, 7);
    side = 0; mirror(() => { const right = side++ === 0; if (look.face === 'wink' && right) eyeArc(); else if (look.face === 'happy') eyeKyu(); else eyeOpen(look.face === 'sleepy' || look.face === 'smug'); });
    const M = '#8c3440';
    const big = () => { g.moveTo(-17, 44); g.quadraticCurveTo(0, 50, 17, 44); g.quadraticCurveTo(15, 68, 0, 68); g.quadraticCurveTo(-15, 68, -17, 44); g.closePath(); };
    if (look.face === 'open' || look.face === 'happy') { shape(big, '#b8424f', M, 4); inside(big, () => shape(() => oval(0, 68, 12, 8), '#ff9a9a')); }
    else if (look.face === 'cat' || look.face === 'wink') shape(() => { g.moveTo(-15, 46); g.quadraticCurveTo(-8, 57, 0, 47); g.quadraticCurveTo(8, 57, 15, 46); }, null, M, 4.5);
    else if (look.face === 'sleepy') shape(() => oval(0, 51, 6, 5), '#b8424f', M, 4);
    else if (look.face === 'smug') shape(() => { g.moveTo(-12, 47); g.quadraticCurveTo(4, 58, 15, 43); }, null, M, 4.5);
    else shape(() => { g.moveTo(-12, 46); g.quadraticCurveTo(0, 58, 12, 46); }, null, M, 4.5);
    if (look.acc === 'eyepatch') { shape(() => { g.moveTo(-82, 4); g.lineTo(84, -30); }, null, '#3c3444', 6); shape(() => { g.moveTo(-62, 2); g.quadraticCurveTo(-38, -8, -14, -2); g.quadraticCurveTo(-14, 42, -38, 46); g.quadraticCurveTo(-62, 42, -62, 2); }, '#fdfbff', '#9b93a8'); }

    /* けもの耳・角（前髪の後ろ） */
    const ear = (outer, inner, innerColor = '#ffb9bd') => mirror(() => { shape(() => { g.moveTo(outer[0], outer[1]); g.quadraticCurveTo(outer[2], outer[3], outer[4], outer[5]); g.quadraticCurveTo(outer[6], outer[7], outer[8], outer[9]); g.closePath(); }, H, Hi); if (inner) shape(() => { g.moveTo(inner[0], inner[1]); g.quadraticCurveTo(inner[2], inner[3], inner[4], inner[5]); g.quadraticCurveTo(inner[6], inner[7], inner[8], inner[9]); g.closePath(); }, innerColor); });
    const horn = (pts, fill, line) => mirror(() => { shape(() => { g.moveTo(pts[0], pts[1]); g.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]); g.quadraticCurveTo(pts[6], pts[7], pts[8], pts[9]); g.closePath(); }, fill, line); });
    switch (look.ears) {
      case 'cat': ear([26, -88, 46, -138, 80, -146, 96, -104, 84, -52], [46, -92, 58, -122, 76, -128, 84, -102, 78, -72]); break;
      case 'fox': ear([22, -88, 42, -154, 84, -164, 106, -112, 86, -50], [46, -92, 58, -132, 80, -140, 90, -108, 80, -70], '#fff3e2'); break;
      case 'wolf': ear([24, -90, 50, -146, 88, -150, 100, -104, 88, -50], [48, -92, 64, -124, 82, -130, 88, -102, 80, -70], light(H)); break;
      case 'bear': mirror(() => { shape(() => oval(64, -92, 30, 30), H, Hi); shape(() => oval(65, -92, 16, 16), '#ffcfb8'); }); break;
      case 'oni': horn([26, -96, 32, -134, 46, -148, 58, -118, 60, -84], '#fff1cf', '#8a5a3c'); break;
      case 'devil': horn([34, -92, 40, -148, 88, -146, 60, -122, 72, -76], '#6b4a78', '#33243d'); break;
      case 'dragon': horn([40, -88, 56, -138, 112, -140, 84, -112, 76, -66], '#f2d27a', '#7d5a2a'); break;
      case 'rabbit': mirror(() => { shape(() => { g.moveTo(20, -90); g.bezierCurveTo(12, -160, 44, -186, 58, -156); g.bezierCurveTo(68, -130, 62, -106, 58, -84); g.closePath(); }, H, Hi); shape(() => { g.moveTo(32, -96); g.bezierCurveTo(28, -146, 44, -162, 50, -144); g.bezierCurveTo(54, -126, 50, -108, 48, -94); g.closePath(); }, '#ffb9bd'); }); break;
    }

    /* 前髪 */
    const FRONT = {
      notch: [60, -24, 46, -12, 42, -40, 18, -8, 10, -38, -12, -10, -22, -40, -44, -12, -60, -24],
      sweep: [58, -36, 46, -46, 30, -72, 14, -40, -8, -14, -14, -36, -34, -8, -44, -28, -58, -10, -64, -20],
      center: [68, 4, 44, -28, 2, -76, -44, -28, -68, 4],
      blunt: [66, -16, 34, -14, 30, -24, 26, -13, 0, -11, -28, -13, -32, -24, -36, -14, -66, -16],
      mess: [62, -14, 48, -4, 38, -40, 24, -6, 12, -36, -4, 8, -14, -36, -34, -2, -44, -34, -54, -2, -64, -18],
      oneeye: [58, -36, 40, -50, 26, -72, 8, -40, -10, -8, -14, 20, -30, 46, -44, 40, -58, 44, -64, 10]
    }[look.bangs] || [];
    const front = () => {
      g.moveTo(-86, 44); g.bezierCurveTo(-108, 10, -106, -110, 0, -112); g.bezierCurveTo(106, -110, 108, 10, 86, 44);
      g.quadraticCurveTo(70, 26, 69, -8);
      let px = 69, py = -8;
      for (let i = 0; i < FRONT.length; i += 2) { const nx = FRONT[i], ny = FRONT[i + 1]; g.quadraticCurveTo((px + nx) / 2 + (nx < px ? 2 : 0), (py + ny) / 2 + (ny > py ? -5 : 5), nx, ny); px = nx; py = ny; }
      g.quadraticCurveTo(-68, -12, -69, -8); g.quadraticCurveTo(-70, 26, -86, 44); g.closePath();
    };
    shape(front, H, Hi);
    inside(front, () => {
      g.save(); g.globalAlpha = .55; shape(() => { g.moveTo(-84, -44); g.quadraticCurveTo(0, -92, 84, -44); g.lineTo(80, -34); g.lineTo(66, -48); g.lineTo(52, -42); g.lineTo(36, -60); g.lineTo(18, -52); g.lineTo(0, -66); g.lineTo(-18, -53); g.lineTo(-36, -60); g.lineTo(-54, -42); g.lineTo(-68, -48); g.lineTo(-80, -34); g.closePath(); }, light(H)); g.restore();
      g.save(); g.globalAlpha = .45; shape(() => { g.moveTo(-90, 46); g.quadraticCurveTo(-78, 20, -78, -20); g.moveTo(90, 46); g.quadraticCurveTo(78, 20, 78, -20); }, null, Hs, 9); g.restore();
    });
    if (look.hair !== 'spiky' && look.ears === 'none' && look.acc !== 'beret' && look.acc !== 'cap' && look.acc !== 'crown') shape(() => { g.moveTo(-6, -110); g.quadraticCurveTo(2, -140, 28, -136); g.quadraticCurveTo(10, -126, 10, -109); g.closePath(); }, H, Hi, 4);
    /* まゆ */
    g.save(); g.globalAlpha = .85; mirror(() => shape(() => { if (look.face === 'smug') { g.moveTo(26, -13); g.lineTo(52, -20); } else { g.moveTo(26, -18); g.quadraticCurveTo(38, -25, 51, -18); } }, null, Hi, 4)); g.restore();

    /* 前の飾り */
    if (look.ears === 'dog') mirror(() => shape(() => { g.moveTo(54, -96); g.bezierCurveTo(98, -112, 128, -60, 114, -18); g.bezierCurveTo(106, 2, 88, -6, 86, -28); g.bezierCurveTo(84, -54, 74, -72, 54, -96); }, Hs, Hi));
    if (look.ears === 'halo') { shape(() => oval(0, -140, 48, 12), null, '#c99a2e', 14); shape(() => oval(0, -140, 48, 12), null, '#ffe27a', 7); }
    if (look.ears === 'bird') { shape(() => { g.moveTo(0, -108); g.bezierCurveTo(-34, -150, -10, -164, 2, -146); g.bezierCurveTo(10, -172, 40, -158, 16, -108); g.closePath(); }, light(H), Hi); }
    const bow = (bx, by, s, a, color) => { g.save(); g.translate(bx, by); g.rotate(a); g.scale(s, s); mirror(() => shape(() => { g.moveTo(0, 0); g.bezierCurveTo(16, -28, 44, -26, 42, 0); g.bezierCurveTo(44, 26, 16, 28, 0, 0); }, color, ink(color))); shape(() => oval(0, 0, 9, 10), color, ink(color)); g.restore(); };
    const accent = lum(mix(H, W, .5)) > 0 && Math.abs(lum(H) - lum(W)) < .12 ? '#e9677a' : W;
    switch (look.acc) {
      case 'glasses': mirror(() => { shape(() => { g.roundRect ? g.roundRect(16, -6, 46, 44, 18) : g.rect(16, -6, 46, 44); }, 'rgba(255,255,255,.18)', '#53404f', 5); shape(() => { g.moveTo(62, 10); g.lineTo(82, 5); }, null, '#53404f', 5); }); shape(() => { g.moveTo(-16, 12); g.quadraticCurveTo(0, 5, 16, 12); }, null, '#53404f', 5); break;
      case 'headphone': shape(() => { g.moveTo(-94, 4); g.bezierCurveTo(-104, -138, 104, -138, 94, 4); }, null, '#2f3140', 19); shape(() => { g.moveTo(-94, 4); g.bezierCurveTo(-104, -138, 104, -138, 94, 4); }, null, '#4c5066', 10); mirror(() => { shape(() => oval(95, 14, 17, 28), '#4c5066', '#2f3140'); shape(() => oval(99, 14, 8, 17), accent); }); break;
      case 'ribbon': bow(58, -88, .95, .5, accent); break;
      case 'flower': for (let i = 0; i < 5; i++) { const a = i * Math.PI * .4 - .6; shape(() => oval(66 + Math.cos(a) * 15, -66 + Math.sin(a) * 15, 13, 13), '#fff0f3', '#c56a80', 4); } shape(() => oval(66, -66, 15, 15), '#fff0f3'); shape(() => oval(66, -66, 8, 8), '#f3c14b'); break;
      case 'crown': shape(() => { g.moveTo(-36, -100); g.lineTo(-44, -146); g.lineTo(-20, -126); g.lineTo(0, -156); g.lineTo(20, -126); g.lineTo(44, -146); g.lineTo(36, -100); g.quadraticCurveTo(0, -110, -36, -100); g.closePath(); }, '#f8d155', '#8a6420'); shape(() => oval(0, -118, 7, 8), '#e9677a', '#8a6420', 3); break;
      case 'beret': shape(() => { g.moveTo(-84, -70); g.bezierCurveTo(-118, -122, -40, -152, 20, -144); g.bezierCurveTo(98, -138, 112, -92, 82, -68); g.quadraticCurveTo(0, -112, -84, -70); g.closePath(); }, accent, ink(accent)); shape(() => { g.moveTo(8, -144); g.lineTo(14, -158); }, null, ink(accent), 9); break;
      case 'cap': shape(() => { g.moveTo(-90, -58); g.bezierCurveTo(-88, -152, 88, -152, 90, -58); g.quadraticCurveTo(0, -92, -90, -58); g.closePath(); }, accent, ink(accent)); shape(() => { g.moveTo(-74, -66); g.quadraticCurveTo(0, -96, 74, -66); g.quadraticCurveTo(70, -36, 0, -46); g.quadraticCurveTo(-70, -36, -74, -66); g.closePath(); }, shade(accent), ink(accent)); break;
      case 'pin': for (const o of [0, 1]) shape(() => { g.moveTo(46, -50 + o * 14); g.lineTo(76, -44 + o * 14); }, null, ink(accent), 12), shape(() => { g.moveTo(46, -50 + o * 14); g.lineTo(76, -44 + o * 14); }, null, accent, 6); break;
    }
    g.restore();
  };
})();
