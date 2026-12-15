"""Browser game: きうい走 (endless runner)."""

ROUTE = '/games/kiwi-run/'
TITLE = 'きうい走'
DESCRIPTION = 'キウイ鳥のきういがガラクタ通りを大爆走！ジャンプでコーンや段ボール、工事の穴、カラスをよけてキウイを集める、ブラウザで遊べる無料ゲーム。PC・スマホ対応。'
SCREENSHOT = '/assets/screenshots/kiwi-run.png'
SCREENSHOT_ALT = '四角い茶色のキウイ鳥のきういが、町並みの中をキウイを集めながら走るゲーム画面'

STAGE = '''<div class="kc-stage" id="kc-stage">
<canvas id="kc-canvas" width="960" height="540" tabindex="0" aria-label="ゲーム画面。スペースキーかタップでジャンプ"></canvas>
<div class="kc-tools"><button type="button" id="kc-pause" hidden>一時停止</button><button type="button" id="kc-mute" aria-pressed="false">音：オン</button><button type="button" id="kc-full">全画面</button></div>
<div class="kc-panel" id="kc-title"><div class="kc-card">
<h2>きうい走</h2><p class="kc-sub">ガラクタ通りを大爆走！ キウイを集めて、どこまで行ける？</p>
<dl class="kc-keys"><dt>ジャンプ</dt><dd>スペース・↑キー・画面タップ</dd><dt>2段ジャンプ</dt><dd>空中でもう一回</dd><dt>高く跳ぶ</dt><dd>長押し（短く押すと小ジャンプ）</dd><dt>一時停止</dt><dd>P・Escキー</dd></dl>
<button type="button" class="kc-btn" id="kc-start">スタート</button>
<p class="kc-note" id="kc-best-title"></p></div></div>
<div class="kc-panel" id="kc-over" hidden><div class="kc-card">
<h2>ころんだ！</h2><p class="kc-big" id="kc-score">0</p><p class="kc-sub" id="kc-detail"></p><p class="kc-best" id="kc-best"></p>
<div class="kc-row"><button type="button" class="kc-btn" id="kc-retry">もう一回</button><a class="kc-btn kc-ghost" id="kc-share" href="https://x.com/intent/post" target="_blank" rel="noopener noreferrer">Xでシェア ↗</a></div></div></div>
<div class="kc-panel" id="kc-paused" hidden><div class="kc-card"><h2>ひと休み中</h2><p class="kc-sub">準備ができたら再開しよう</p><button type="button" class="kc-btn" id="kc-resume">つづける</button></div></div>
</div>
<p class="kc-rotate">スマホは横向きにすると大きく遊べます</p>'''


def content(settings):
    from render import esc
    contact = esc(settings['contact_url'])
    return f'''<nav class="crumb" aria-label="パンくず"><a href="/">ホーム</a><span>/</span><span>ゲーム</span><span>/</span><span>{TITLE}</span></nav>
<div class="kc-page"><div class="kc-head"><div><div class="eyebrow">ブラウザゲーム · 無料 · PC・スマホ</div><h1>{TITLE}</h1></div><p>インストール不要。このページですぐ遊べます。</p></div>
{STAGE}
<div class="kc-info">
<section><h2>あそびかた</h2><ul><li>スペースキー・↑キー・画面タップでジャンプ。空中でもう一回押すと2段ジャンプ。</li><li>長押しで高く、短く押すと小さく跳びます。</li><li>カラスは跳ばずにくぐり抜けよう。</li><li>キウイ1こで10点。走ったきょり（m）も点数になります。</li></ul></section>
<section><h2>配信・切り抜きで遊ぶとき</h2><p>配信や動画で自由に遊んでOKです。ハッシュタグは <strong>#きうい走</strong>。結果画面の「Xでシェア」から点数を投稿できます。</p></section>
<section><h2>メモ</h2><p>ベストスコアと音の設定は、このブラウザーの中だけに保存されます。外部への送信や広告はありません。不具合は<a href="{contact}" rel="noopener noreferrer">XのDM</a>へどうぞ。</p></section>
</div></div>'''
