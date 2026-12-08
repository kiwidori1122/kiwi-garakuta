// Live Studio のページの中(MAIN world)で動く部分。
// チャット欄の各コメントが持っているデータ(messageId・本文・名前・アイコンなど)を読み、
// 拡張の別の部分(content.js)へ window.postMessage で渡す。ページの見た目は一切変えない。
(() => {
  "use strict";
  if (window.__kiwiXChatBridge) return;
  window.__kiwiXChatBridge = true;

  const sent = new Map();      // messageId -> 最後に見た時刻
  const removed = new Set();
  let lastBeat = 0;

  // React の内部から、その要素に渡されているデータを探す
  function propsOf(el) {
    const fk = Object.keys(el).find((k) => k.startsWith("__reactFiber"));
    let f = fk ? el[fk] : null;
    for (let i = 0; i < 10 && f; i++) {
      const p = f.memoizedProps;
      if (p && typeof p === "object" && p.message && typeof p.message === "object") return p;
      f = f.return;
    }
    return null;
  }

  // messageId は桁数の同じ数字の文字列。新しいほど大きい
  const newer = (a, b) => (a.length !== b.length ? a.length > b.length : a > b);

  // その行が「メッセージが削除されました」の表示になっているか
  // (削除の表示は、本文と同じ場所に出ることも、別の場所に出ることもあるので、文字だけで見る)
  const DELETED_RE = /^(メッセージが削除されました|このメッセージは削除されました|Message (was )?deleted|This message (was|has been) deleted)$/i;
  function rowShowsDeleted(row, text) {
    for (const el of row.querySelectorAll("span, div, p, i, em")) {
      const t = (el.textContent || "").trim();
      if (t && t !== text && DELETED_RE.test(t)) return true;
    }
    return false;
  }

  function isDeleted(p, row) {
    const m = p.message || {};
    if (rowShowsDeleted(row, typeof m.text === "string" ? m.text.trim() : "")) return true;
    const mod0 = p.moderation;
    if (mod0 && mod0.mutedUserIds && m.user && m.user.restId && mod0.mutedUserIds[m.user.restId]) return true;
    const mod = p.moderation;
    if (m.isDeleted || m.deleted || m.removed || m.isRemoved) return true;
    if (mod && typeof mod === "object") {
      for (const k of ["isDeleted", "deleted", "removed", "isRemoved", "isHidden", "hidden"]) if (mod[k] === true) return true;
    }
    return false;
  }

  function scan() {
    const rows = new Map();
    for (const av of document.querySelectorAll('[data-slot="avatar"]')) {
      const row = av.closest("div.flex.flex-col");
      if (!row || rows.has(row)) continue;
      const p = propsOf(row);
      if (p) rows.set(row, p);
    }
    const msgs = [];
    const dels = [];
    const now = Date.now();
    const visible = new Set();
    for (const [row, p] of rows) {
      const m = p.message;
      const id = String(m.messageId || m.messageUuid || "");
      if (!id) continue;
      visible.add(id);
      if (isDeleted(p, row)) {
        if (!removed.has(id)) { removed.add(id); dels.push(id); }
        continue;
      }
      if (sent.has(id) || removed.has(id)) { sent.set(id, now); continue; }
      const u = m.user || {};
      const text = typeof m.text === "string" ? m.text : "";
      if (!text) continue;
      sent.set(id, now);
      const badges = [];
      if (u.restId && p.hostRestId && String(u.restId) === String(p.hostRestId)) badges.push("owner");
      if (u.isSubscriber) badges.push("member");
      if (u.isModerator || (p.moderation && p.moderation.isModerator)) badges.push("moderator");
      msgs.push({
        id,
        name: String(u.name || u.screenName || ""),
        user: String(u.screenName || ""),
        photo: String(u.avatarUrl || ""),
        text,
        ts: Date.parse(m.sentAt) || now,
        badges,
      });
    }
    // 表示から消えたコメント: 前後のコメントはまだ見えているのに、それだけ無くなった → 削除とみなす
    // (古いコメントが上から流れて消えただけのものは、削除にしない)
    if (visible.size > 0) {
      let oldest = null;
      for (const id of visible) if (oldest === null || newer(oldest, id)) oldest = id;
      for (const id of sent.keys()) {
        if (!visible.has(id) && !removed.has(id) && newer(id, oldest) && sent.get(id) > now - 15 * 60 * 1000) {
          removed.add(id);
          dels.push(id);
        }
      }
    }
    if (msgs.length || dels.length || now - lastBeat > 20000) {
      lastBeat = now;
      window.postMessage({ source: "kiwi-x-chat", body: { page: "live-studio", messages: msgs, removes: dels, heartbeat: true } }, location.origin);
    }
    // 覚えておく数を抑える
    if (sent.size > 3000) for (const [id, t] of sent) if (t < now - 3 * 60 * 60 * 1000) sent.delete(id);
  }

  let timer = null;
  const kick = () => { if (!timer) timer = setTimeout(() => { timer = null; try { scan(); } catch (e) {} }, 300); };
  new MutationObserver(kick).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(() => { try { scan(); } catch (e) {} }, 2000);
})();
