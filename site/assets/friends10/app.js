/* なかよし10人イラスト: 画面の操作 */
(() => {
  'use strict';
  const F = window.Friends10, $ = id => document.getElementById('fr-' + id);
  const PAGE = 'https://kiwi-garakuta.pages.dev/friends10/', TAG = '#なかよし10人イラスト', MAX = 10;
  const state = { mode: '', events: [], ranking: [], removed: new Set(), edits: new Map(), manual: [], me: null, selected: '', titleEdited: false };

  const LOOKS = [['hair', '髪型', F.HAIR], ['bangs', '前髪', F.BANGS], ['ears', '耳・角・羽', F.EARS], ['acc', '小物', F.ACCS], ['outfit', '服', F.OUTFITS], ['face', '表情', F.FACES], ['pose', 'ポーズ', F.POSES], ['hairColor', '髪の色'], ['eyeColor', '目の色'], ['wearColor', '服の色'], ['skin', '肌の色']];
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
  const fill = (select, list) => select.replaceChildren(...list.map(([value, textContent]) => el('option', { value, textContent })));
  const say = (text, error = false) => { $('status').textContent = text; $('status').classList.toggle('is-error', error); };

  /* 期間 */
  const range = () => { const y = Number($('period').value); return y ? { from: +new Date(y, 0, 1), to: +new Date(y + 1, 0, 1) } : {}; };
  const total = p => p.reply + p.quote + p.mention + p.rt;

  /* 見た目と名前の直しは人ごとに覚えておき、期間を変えても残す */
  function person(p, rank) {
    let edit = state.edits.get(p.key);
    if (!edit) state.edits.set(p.key, edit = { look: F.makeLook(p.handle || p.key, p.name || p.handle), name: null, icon: null, fresh: '' });
    return { ...p, rank, total: total(p), name: edit.name ?? (edit.fresh || p.name), look: edit.look, icon: edit.icon };
  }
  function people() {
    const list = state.mode === 'manual' ? state.manual : state.ranking.filter(p => !state.removed.has(p.key)).slice(0, MAX);
    return list.map((p, i) => person(p, i + 1));
  }
  const self = () => $('me').checked ? { ...person(state.me, 0), isMe: true } : null;
  const everyone = () => [...people(), self()].filter(Boolean);
  const current = () => everyone().find(p => p.key === state.selected);

  function autoTitle(count) {
    const y = $('period').value;
    return state.mode === 'manual' ? `なかよし${count}人` : `${y && y !== 'all' ? y + '年に' : ''}よく絡んだ${count}人`;
  }
  function draw() {
    const list = people();
    if (!state.titleEdited) $('title').value = autoTitle(list.length);
    F.drawScene($('canvas'), list, self(), { title: $('title').value, scene: $('scene').value, names: $('names').value, ranks: $('ranks').checked && state.mode !== 'manual', counts: $('counts').checked && state.mode !== 'manual', icons: $('style').value === 'icon' });
    $('style-box').hidden = !everyone().some(p => p.icon);
    $('icons-box').hidden = state.mode === 'demo';
    $('canvas').setAttribute('aria-label', `${$('title').value}の集合イラスト。${list.map(p => p.name || p.handle).join('、')}`);
    $('post').href = 'https://x.com/intent/post?text=' + encodeURIComponent(`${$('title').value}をイラストにしました！\n${TAG}\n${PAGE}`);
  }
  function portrait(canvas, p, head) {
    const look = p.look, icon = $('style').value === 'icon' ? p.icon : null;
    const g = canvas.getContext('2d'); g.clearRect(0, 0, canvas.width, canvas.height);
    if (head) F.drawCharacter(g, look, canvas.width / 2, canvas.height * .6, canvas.width / 262, false, icon); else F.drawCharacter(g, look, canvas.width / 2, 190, 1, false, icon);
  }
  function showPeople() {
    const list = everyone();
    if (!list.some(p => p.key === state.selected)) state.selected = list[0]?.key || '';
    const buttons = list.map(p => {
      const canvas = el('canvas', { width: 168, height: 168 }); canvas.setAttribute('aria-hidden', 'true'); portrait(canvas, p, true);
      const button = el('button', { type: 'button', className: 'fr-person' }, canvas, el('span', { textContent: (p.isMe ? '自分：' : state.mode === 'manual' ? '' : p.rank + '位 ') + (p.name || '@' + p.handle) }));
      button.dataset.key = p.key; button.setAttribute('aria-pressed', String(p.key === state.selected));
      button.addEventListener('click', () => { state.selected = p.key; showPeople(); showEditor(); $('people').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true }); });
      return button;
    });
    if (state.mode === 'manual' && state.manual.length < MAX) { const add = el('button', { type: 'button', className: 'fr-person', id: 'fr-add', textContent: '＋ 人を足す' }); add.addEventListener('click', () => { addManual(); refresh(); $('name').focus(); $('name').select(); }); buttons.push(add); }
    $('people').replaceChildren(...buttons);
  }
  function showEditor() {
    const p = current(); $('editor').hidden = !p; if (!p) return;
    portrait($('portrait'), p, false);
    $('handle-box').hidden = state.mode !== 'manual'; $('handle').value = p.handle;
    $('name').value = p.name || '';
    $('stats').textContent = p.isMe ? '自分のキャラです。' : state.mode === 'manual' ? '' : `${p.handle ? '@' + p.handle + ' · ' : ''}リプ${p.reply} · 引用${p.quote} · メンション${p.mention} · リポスト${p.rt}`;
    for (const [key] of LOOKS) $('look-' + key).value = p.look[key];
    $('remove').hidden = !!p.isMe;
  }
  function refresh() {
    if (state.mode !== 'manual') state.ranking = F.rank(state.events, { ...range(), rt: $('rt').checked });
    $('restore').hidden = state.mode === 'manual' || !state.removed.size;
    draw(); showPeople(); showEditor();
    if (state.mode !== 'manual' && !people().length) $('done').textContent = 'この期間に絡んだ人が見つかりませんでした。期間を変えてみてください。';
  }
  function afterEdit() { draw(); const p = current(); portrait($('portrait'), p, false); const b = [...$('people').children].find(n => n.dataset.key === p.key); if (b) { portrait(b.querySelector('canvas'), p, true); b.querySelector('span').textContent = (p.isMe ? '自分：' : state.mode === 'manual' ? '' : p.rank + '位 ') + (p.name || '@' + p.handle); } }

  const DONE = $('done').textContent;
  function open(mode, { events = [], me, year } = {}) {
    Object.assign(state, { mode, events, me, removed: new Set(), edits: new Map(), selected: '', titleEdited: false });
    const years = F.years(events);
    fill($('period'), [...years.map(y => [y, y + '年']), ['all', 'ぜんぶの期間']]);
    /* 1月のうちは、まだ少ない今年より去年を先に出す */
    const now = new Date(), usual = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    $('period').value = String(years.includes(year ?? usual) ? year ?? usual : years[0] ?? 'all');
    for (const id of ['period-box', 'rt-box']) $(id).hidden = mode === 'manual';
    for (const id of ['ranks', 'counts']) $(id).closest('label').hidden = mode === 'manual';
    $('done').textContent = DONE; $('icons-status').textContent = ''; $('style').value = 'icon'; $('work').hidden = false; refresh();
    $('work-title').focus({ preventScroll: true }); $('work').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  const blank = (key, name, handle = '') => ({ key, name, handle, reply: 0, quote: 0, mention: 0, rt: 0 });

  /* アーカイブ */
  let busy = false;
  async function load(files) {
    if (busy || !files.length) return;
    busy = true; $('pick').disabled = true; say('アーカイブを開いています…');
    try {
      const data = await F.readArchive([...files], say);
      if (!data.events.length) throw Object.assign(new Error('ほかの人へのリプやメンションが見つかりませんでした。'), { friendly: true });
      say(`${data.total.toLocaleString('ja-JP')}件の投稿を数えました。`);
      const a = data.account;
      open('archive', { events: data.events, me: { ...blank('me', a?.name || '自分', a?.handle || ''), accountId: a?.id || '' } });
    } catch (error) { console.error(error); say(error.friendly ? error.message : 'うまく読めませんでした。ZIPをダウンロードし直すか、展開した中の data/tweets.js を選んでみてください。', true); }
    finally { busy = false; $('pick').disabled = false; $('file').value = ''; }
  }

  /* 名前を手で入れる */
  let serial = 0;
  function addManual() { const n = ++serial, p = blank('manual-' + n + '-' + Math.random(), 'おともだち' + (state.manual.length + 1)); state.manual.push(p); state.selected = p.key; }

  /* サンプル（架空の人） */
  function demo() {
    const names = ['ねこまる🐱', '深夜のラーメン部', 'さくらもち🌸', 'うさみ@歌の練習中', 'オオカミ見習い', 'みどりのゲーマー', '天使ちゃん👼', 'たつのこ🐉', 'コーヒーめがね👓', 'つきよ🌙', 'くまのパン屋'];
    const year = new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear(), at = +new Date(year, 5, 1), events = [];
    names.forEach((name, i) => { for (let n = 0; n < 60 - i * 5; n++) events.push({ at: at + n, kind: n % 5 === 4 ? 'mention' : n % 9 === 8 ? 'rt' : 'reply', id: 'demo' + i, handle: 'sample_' + (i + 1), name }); });
    say('架空の人たちのサンプルです。'); open('demo', { events, me: blank('me', 'わたし', 'sample_me'), year });
  }

  /* アイコンの色を、髪・目・服に移す */
  function colorsFromIcon(icon) {
    const size = 48, canvas = el('canvas', { width: size, height: size }), g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(icon, 0, 0, size, size);
    const data = g.getImageData(0, 0, size, size).data, at = (x, y) => { const i = (y * size + x) * 4; return data[i + 3] < 128 ? null : [data[i], data[i + 1], data[i + 2]]; };
    const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), vivid = c => Math.max(...c) - Math.min(...c);
    const corners = [at(1, 1), at(size - 2, 1)].filter(Boolean), skin = c => c[0] > 205 && c[1] > 165 && c[2] > 140 && c[0] - c[2] > 12 && c[0] - c[2] < 80 && c[0] > c[1];
    const best = (x0, x1, y0, y1, weigh, avoid = []) => {
      const boxes = new Map();
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const c = at(x, y); if (!c || skin(c) || corners.some(k => far(k, c) < 36) || avoid.some(k => far(k, c) < 60)) continue; const key = c.map(v => v >> 5).join(), b = boxes.get(key) || [0, 0, 0, 0]; const w = weigh(c); b[0] += w; for (let i = 0; i < 3; i++) b[i + 1] += c[i] * w; boxes.set(key, b); }
      const top = [...boxes.values()].sort((a, b) => b[0] - a[0])[0]; return top && top[0] > 0 ? top.slice(1).map(v => v / top[0]) : null;
    };
    const hair = best(8, 40, 3, 26, () => 1), eye = best(12, 36, 16, 34, c => vivid(c) > 50 ? vivid(c) : 0, hair ? [hair] : []), wear = best(6, 42, 36, 48, () => 1, hair ? [hair] : []);
    const out = {}; if (hair) out.hairColor = F.color.hex(hair); if (eye) out.eyeColor = F.color.hex(eye); if (wear) out.wearColor = F.color.hex(wear); return out;
  }

  const setIcon = (edit, icon) => { edit.icon = icon; Object.assign(edit.look, colorsFromIcon(icon)); };

  /* 出ている人のうち、まだアイコンがない人の分だけ取りに行く */
  let fetching = false;
  async function fetchIcons() {
    if (fetching) return;
    const targets = everyone().filter(p => p.handle && !p.icon).map(p => ({ p, edit: state.edits.get(p.key) })), note = $('icons-status');
    if (!targets.length) { note.textContent = everyone().some(p => p.icon) ? 'アイコンは全員分そろっています。' : '@IDが入っている人がいません。見た目を直すところで@IDを入れてください。'; return; }
    fetching = true; $('icons').disabled = true;
    const mode = state.edits, queue = [...targets], missed = []; let done = 0, broken = 0, unsure = false, limit = false;
    note.textContent = `アイコンを取っています（0/${targets.length}）`;
    const work = async () => {
      for (let t; (t = queue.shift());) {
        try { const r = await F.fetchIcon(t.p.handle, /^\d+$/.test(t.p.key) ? t.p.key : t.p.isMe ? t.p.accountId : ''); if (r) { setIcon(t.edit, r.icon); t.edit.fresh = r.name; unsure ||= r.unsure; } else missed.push('@' + t.p.handle); } catch (error) { broken++; limit ||= error.limit; missed.push('@' + t.p.handle); }
        note.textContent = `アイコンを取っています（${++done}/${targets.length}）`;
      }
    };
    await Promise.all([work(), work(), work()]);
    fetching = false; $('icons').disabled = false;
    if (mode !== state.edits) { note.textContent = ''; return; }
    const got = targets.length - missed.length;
    note.textContent = [got ? `${got}人分のアイコンを入れました。` : 'アイコンを取れませんでした。', got && missed.length ? `取れなかった人：${missed.join('、')}。` : '', limit ? '取得サービスの1日の上限になったので、残りは明日か、アイコン画像を自分で選んでください。' : missed.length ? 'その人を選んで、アイコン画像を自分で入れられます。' : '', unsure ? '違う人のアイコンになっていないか、保存の前に見てください。' : ''].join('');
    refresh();
  }

  /* 保存 */
  const blob = () => new Promise((ok, no) => $('canvas').toBlob(b => b ? ok(b) : no(new Error('toBlob')), 'image/png'));
  const NAME = 'nakayoshi10.png';
  async function save() { const url = URL.createObjectURL(await blob()), a = el('a', { href: url, download: NAME }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); $('done').textContent = '画像を保存しました。Xの投稿に付けてどうぞ。'; }
  async function copy() {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); $('done').textContent = 'コピーしました。Xの投稿画面で貼り付けてください。'; }
    catch { $('done').textContent = 'このブラウザーではコピーできませんでした。「画像を保存」を使ってください。'; }
  }

  /* 画面をつなぐ */
  fill($('scene'), F.SCENES);
  for (const [key, label, list] of LOOKS) {
    const input = list ? el('select') : el('input', { type: 'color' }); input.id = 'fr-look-' + key; if (list) fill(input, list);
    input.addEventListener(list ? 'change' : 'input', () => { state.edits.get(state.selected).look[key] = input.value; afterEdit(); });
    $('looks').append(el('label', {}, label, input));
  }
  $('pick').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', e => load(e.target.files));
  for (const type of ['dragover', 'drop']) document.addEventListener(type, e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  $('drop').addEventListener('dragover', () => $('drop').classList.add('is-over'));
  $('drop').addEventListener('dragleave', () => $('drop').classList.remove('is-over'));
  $('drop').addEventListener('drop', e => { $('drop').classList.remove('is-over'); load(e.dataTransfer.files); });
  $('manual').addEventListener('click', () => { state.manual = []; for (let i = 0; i < 3; i++) addManual(); say('名前を入れて、人を足していってください。'); open('manual', { me: blank('me', '自分') }); });
  $('demo').addEventListener('click', demo);
  $('title').addEventListener('input', () => { state.titleEdited = $('title').value !== ''; if (state.titleEdited) draw(); });
  $('title').addEventListener('blur', draw);
  for (const id of ['scene', 'names', 'ranks', 'counts']) $(id).addEventListener('change', draw);
  for (const id of ['period', 'rt', 'me']) $(id).addEventListener('change', () => { $('done').textContent = DONE; refresh(); });
  $('name').addEventListener('input', () => { state.edits.get(state.selected).name = $('name').value; afterEdit(); });
  $('handle').addEventListener('input', () => {
    const p = state.selected === 'me' ? state.me : state.manual.find(v => v.key === state.selected); if (!p) return;
    p.handle = (/^(?:https?:\/\/(?:www\.)?(?:x|twitter)\.com\/)?@?(\w{1,15})(?:[/?].*)?$/.exec($('handle').value.trim()) || [])[1] || '';
    const edit = state.edits.get(p.key); edit.icon = null; edit.fresh = ''; afterEdit();
  });
  $('style').addEventListener('change', refresh); $('icons').addEventListener('click', fetchIcons);
  $('shuffle').addEventListener('click', () => { state.edits.get(state.selected).look = F.makeLook(Math.random()); showEditor(); afterEdit(); });
  $('icon').addEventListener('click', () => $('icon-file').click());
  $('icon-file').addEventListener('change', async e => { const file = e.target.files[0]; e.target.value = ''; if (!file) return; try { setIcon(state.edits.get(state.selected), await F.iconFromBlob(file)); draw(); showEditor(); afterEdit(); } catch { $('stats').textContent = 'この画像は読めませんでした。PNGかJPEGを選んでください。'; } });
  $('remove').addEventListener('click', () => { if (state.mode === 'manual') state.manual = state.manual.filter(p => p.key !== state.selected); else state.removed.add(state.selected); refresh(); });
  $('restore').addEventListener('click', () => { state.removed.clear(); refresh(); });
  $('save').addEventListener('click', save); $('copy').addEventListener('click', copy);
  try { if (navigator.canShare?.({ files: [new File([''], NAME, { type: 'image/png' })] }) && matchMedia('(pointer: coarse)').matches) $('share').hidden = false; } catch { /* 共有なし */ }
  $('share').addEventListener('click', async () => { try { await navigator.share({ files: [new File([await blob()], NAME, { type: 'image/png' })], text: `${$('title').value}をイラストにしました！ ${TAG} ${PAGE}` }); } catch { /* 取り消し */ } });
})();
