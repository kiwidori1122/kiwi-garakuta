/* なかよし10人イラスト: Xのアーカイブを読む。すべてブラウザーの中で処理し、ツイートとアカウント名のファイル以外は開かない。 */
(() => {
  'use strict';
  const F = window.Friends10 = window.Friends10 || {};
  const TWEET_FILE = /(^|\/)tweets?(-part\d+)?\.js$/i;
  const ACCOUNT_FILE = /(^|\/)account\.js$/i;
  const wanted = name => TWEET_FILE.test(name) || ACCOUNT_FILE.test(name);
  const problem = message => Object.assign(new Error(message), { friendly: true });

  const view = async (file, start, end) => new DataView(await file.slice(start, end).arrayBuffer());

  /* ZIPの目次だけを読み、必要なファイルの位置を探す（数GBのZIPでも全部は読まない） */
  async function listZip(file) {
    const tailStart = Math.max(0, file.size - 65557 - 20);
    const tail = await view(file, tailStart, file.size);
    let at = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { at = i; break; }
    if (at < 0) throw problem('ZIPとして読めませんでした。ダウンロードが途中で止まっていないか確認してください。');
    let count = tail.getUint16(at + 10, true), size = tail.getUint32(at + 12, true), offset = tail.getUint32(at + 16, true);
    if ((count === 0xffff || size === 0xffffffff || offset === 0xffffffff) && at >= 20 && tail.getUint32(at - 20, true) === 0x07064b50) {
      const end64 = Number(tail.getBigUint64(at - 12, true)), d = await view(file, end64, end64 + 56);
      if (d.getUint32(0, true) !== 0x06064b50) throw problem('ZIPの目次を読めませんでした。');
      count = Number(d.getBigUint64(32, true)); size = Number(d.getBigUint64(40, true)); offset = Number(d.getBigUint64(48, true));
    }
    const dir = await view(file, offset, offset + size), decoder = new TextDecoder(), found = [];
    for (let p = 0, n = 0; n < count && p + 46 <= dir.byteLength; n++) {
      if (dir.getUint32(p, true) !== 0x02014b50) break;
      const nameLength = dir.getUint16(p + 28, true), extraLength = dir.getUint16(p + 30, true), commentLength = dir.getUint16(p + 32, true);
      const name = decoder.decode(new Uint8Array(dir.buffer, p + 46, nameLength));
      if (wanted(name)) {
        const entry = { name, method: dir.getUint16(p + 10, true), packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), offset: dir.getUint32(p + 42, true) };
        for (let e = p + 46 + nameLength, stop = e + extraLength; e + 4 <= stop;) {
          const id = dir.getUint16(e, true), length = dir.getUint16(e + 2, true);
          if (id === 1) { let q = e + 4; for (const key of ['size', 'packed', 'offset']) if (entry[key] === 0xffffffff) { entry[key] = Number(dir.getBigUint64(q, true)); q += 8; } }
          e += 4 + length;
        }
        found.push(entry);
      }
      p += 46 + nameLength + extraLength + commentLength;
    }
    return found;
  }

  async function unzip(file, entry) {
    const head = await view(file, entry.offset, entry.offset + 30);
    if (head.getUint32(0, true) !== 0x04034b50) throw problem('ZIPの中のファイルを読めませんでした。');
    const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true), blob = file.slice(start, start + entry.packed);
    if (entry.method === 0) return blob.text();
    if (entry.method !== 8) throw problem('このZIPの圧縮形式には対応していません。展開してから tweets.js を選んでください。');
    if (typeof DecompressionStream === 'undefined') throw problem('このブラウザーではZIPを直接読めません。ブラウザーを新しくするか、展開した中の data/tweets.js を選んでください。');
    return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }

  function parse(text) {
    const at = text.indexOf('=');
    const body = /^\s*window\.YTD\./.test(text) && at > 0 ? text.slice(at + 1) : text;
    try { const list = JSON.parse(body.trim().replace(/;$/, '')); if (Array.isArray(list)) return list; } catch { /* 下で伝える */ }
    throw problem('ファイルの中身を読めませんでした。Xからダウンロードしたままのアーカイブか確認してください。');
  }

  /* files: ZIP 1つ、または展開した tweets.js / account.js / フォルダーの中身 */
  F.readArchive = async (files, progress = () => {}) => {
    const sources = [];
    let sawZip = false;
    for (const file of files) {
      if (/\.zip$/i.test(file.name) || /zip/.test(file.type)) { sawZip = true; for (const entry of await listZip(file)) sources.push({ name: entry.name, text: () => unzip(file, entry) }); }
      else if (wanted(file.webkitRelativePath || file.name)) sources.push({ name: file.name, text: () => file.text() });
    }
    const tweetSources = sources.filter(s => TWEET_FILE.test(s.name));
    if (!tweetSources.length) throw problem(sawZip ? 'このZIPにはツイートのデータ（data/tweets.js）が見つかりませんでした。Xの「データのアーカイブ」のZIPを選んでください。' : 'XのアーカイブのZIPか、展開した中の data/tweets.js を選んでください。');
    let account = null;
    const accountSource = sources.find(s => ACCOUNT_FILE.test(s.name));
    if (accountSource) { const a = parse(await accountSource.text())[0]?.account; if (a) account = { id: String(a.accountId || ''), handle: a.username || '', name: a.accountDisplayName || a.displayName || a.username || '' }; }
    const tweets = [];
    for (let i = 0; i < tweetSources.length; i++) {
      progress(`ツイートを読んでいます（${i + 1}/${tweetSources.length}）`);
      for (const row of parse(await tweetSources[i].text())) tweets.push(row.tweet || row);
    }
    return { account, events: extract(tweets, account), total: tweets.length };
  };

  const MONTH = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  function time(value) {
    const m = /^\w+ (\w+) (\d+) (\d+):(\d+):(\d+) \+0000 (\d+)$/.exec(value || '');
    return m ? Date.UTC(+m[6], MONTH[m[1]], +m[2], +m[3], +m[4], +m[5]) : Date.parse(value);
  }

  /* 1ツイートから「誰に・何をしたか」を取り出す。kind: reply / mention / quote / rt */
  function extract(tweets, account) {
    const events = [], me = (account?.handle || '').toLowerCase(), myId = account?.id || '';
    const mine = (id, handle) => (id && id === myId) || (handle && handle.toLowerCase() === me);
    for (const t of tweets) {
      const at = time(t.created_at), text = t.full_text || t.text || '', mentions = t.entities?.user_mentions || [];
      if (!Number.isFinite(at)) continue;
      const seen = new Set();
      const add = (kind, id, handle, name) => {
        id = id && id !== '-1' ? String(id) : ''; handle = handle || '';
        if ((!id && !handle) || mine(id, handle)) return;
        const key = handle.toLowerCase() || id;
        if (seen.has(key)) return;
        seen.add(key); events.push({ at, kind, id, handle, name: name || '' });
      };
      if (/^RT @\w+:/.test(text)) { const h = /^RT @(\w+):/.exec(text)[1], m = mentions.find(v => v.screen_name?.toLowerCase() === h.toLowerCase()); add('rt', m?.id_str || m?.id, h, m?.name); continue; }
      const replyId = t.in_reply_to_user_id_str || t.in_reply_to_user_id || '', replyHandle = t.in_reply_to_screen_name || '';
      if (replyId || replyHandle) { const m = mentions.find(v => (replyId && String(v.id_str || v.id) === String(replyId)) || v.screen_name?.toLowerCase() === replyHandle.toLowerCase()); add('reply', replyId, replyHandle || m?.screen_name, m?.name); }
      for (const u of t.entities?.urls || []) { const q = /^https?:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/(\w+)\/status\/\d+/i.exec(u.expanded_url || ''); if (q && q[1].toLowerCase() !== 'i') add('quote', '', q[1], ''); }
      for (const m of mentions) add('mention', m.id_str || m.id, m.screen_name, m.name);
    }
    return events;
  }

  F.WEIGHT = { reply: 3, quote: 2, mention: 1, rt: 1 };

  /* 名前も@IDも残っていない人（数字のIDだけの人）は、誰か分からないので外す。
     期間でしぼって人ごとに集計。IDを変えた人も、数字のIDが同じなら1人にまとめる */
  F.rank = (events, { from = -Infinity, to = Infinity, rt = true } = {}) => {
    const idOf = new Map(), people = new Map();
    for (const e of events) if (e.id && e.handle) idOf.set(e.handle.toLowerCase(), e.id);
    for (const e of events) {
      if (e.at < from || e.at >= to || (e.kind === 'rt' && !rt)) continue;
      const key = e.id || idOf.get(e.handle.toLowerCase()) || e.handle.toLowerCase();
      let p = people.get(key);
      if (!p) people.set(key, p = { key, handle: '', name: '', reply: 0, quote: 0, mention: 0, rt: 0, score: 0, last: -Infinity, named: -Infinity });
      p[e.kind]++; p.score += F.WEIGHT[e.kind];
      if (e.at >= p.last) { p.last = e.at; if (e.handle) p.handle = e.handle; }
      if (e.name && e.at >= p.named) { p.named = e.at; p.name = e.name; }
    }
    return [...people.values()].filter(p => p.handle || p.name).sort((a, b) => b.score - a.score || b.reply - a.reply || b.last - a.last);
  };
  F.years = events => [...new Set(events.map(e => new Date(e.at).getFullYear()))].sort((a, b) => b - a);
})();
