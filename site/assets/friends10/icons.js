/* なかよし10人イラスト: ボタンが押されたときだけ、@IDからXの公開アイコンを取ってくる */
(() => {
  'use strict';
  const F = window.Friends10;
  const get = async (url, wait = 12000) => { const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait); try { return await fetch(url, { signal: stop.signal, referrerPolicy: 'no-referrer', credentials: 'omit' }); } finally { clearTimeout(timer); } };

  /* 画像を正方形に切って canvas にする */
  F.iconFromBlob = async blob => {
    const bitmap = await createImageBitmap(blob), side = Math.min(bitmap.width, bitmap.height), canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(400, side);
    canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.width);
    bitmap.close(); return canvas;
  };

  /* 戻り値: { icon, name, unsure } 。見つからなければ null。id が違えば、同じ@IDを別の人が使っているので使わない。予備の取り方では id を確かめられないので unsure にする */
  F.fetchIcon = async (handle, id) => {
    try {
      const r = await get('https://api.fxtwitter.com/' + encodeURIComponent(handle));
      /* 実在する人にも404を返す日があるので、404でも予備の取り方へ進む */
      if (r.ok) {
        const user = (await r.json()).user;
        if (user && id && user.id && String(user.id) !== String(id)) return null;
        const url = (user?.avatar_url || '').replace(/_normal(\.\w+)$/, '_400x400$1');
        if (/^https:\/\/(pbs|abs)\.twimg\.com\//.test(url)) { const image = await get(url); if (image.ok) return { icon: await F.iconFromBlob(await image.blob()), name: user.name || '', unsure: false }; }
      }
    } catch { /* 次の取り方をためす */ }
    const r = await get('https://unavatar.io/x/' + encodeURIComponent(handle) + '?fallback=false');
    if (r.status === 404) return null;
    if (!r.ok) throw Object.assign(new Error('icon ' + r.status), { limit: r.status === 429 });
    return { icon: await F.iconFromBlob(await r.blob()), name: '', unsure: true };
  };
})();
