// コンテンツスクリプトから受け取ったコメントを、このPCの補助プログラムに送る
// (https のページから http://127.0.0.1 へは直接送れないので、ここを経由する)
const HUB = "http://127.0.0.1:18765/api/x/ingest";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.kind !== "kiwi-x-chat") return;
  fetch(HUB, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Kiwi-Hub": "1" },
    body: JSON.stringify(msg.body),
  })
    .then((r) => sendResponse({ ok: r.ok, status: r.status }))
    .catch((e) => sendResponse({ ok: false, error: String(e) }));
  return true; // 非同期で返す
});
