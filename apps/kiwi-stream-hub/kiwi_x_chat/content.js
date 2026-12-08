// ページ(page.js)から届いたコメントを、拡張の裏側(background.js)へ渡すだけ
window.addEventListener("message", (ev) => {
  if (ev.source !== window || ev.origin !== location.origin) return;
  const d = ev.data;
  if (!d || d.source !== "kiwi-x-chat" || !d.body) return;
  try {
    chrome.runtime.sendMessage({ kind: "kiwi-x-chat", body: d.body }, () => void chrome.runtime.lastError);
  } catch (e) {
    // 拡張を更新したあとなど。ページを再読み込みすれば直る
  }
});
