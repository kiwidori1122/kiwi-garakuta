"""Stream hub kit (simulcast panel + combined comments) page."""
from html import escape
from render import image

ROUTE = '/stream-hub/'
TITLE = 'きうい配信まとめパネル'
DESCRIPTION = 'YouTube（横・縦）・Twitch・Xへの同時配信をOBSのパネルからボタン1つで開始・終了。3つのコメントを1列にまとめて配信画面にも出せる、無料のOBS用キット。'
SCREENSHOT = '/assets/screenshots/kiwi-stream-hub.png'
SCREENSHOT_ALT = '配信まとめパネルと、YouTube・Twitch・Xのコメントが混ざって流れる配信画面のコメント欄'


def _esc(value):
    return escape(value, quote=True)


def content(settings):
    config = settings['stream_hub']
    download = _esc(config['download_url'])
    source = _esc(config['source_url'])
    version = _esc(config['version'])
    contact = _esc(settings['contact_url'])
    shot = image(SCREENSHOT, SCREENSHOT_ALT, css='shot', lazy=False)
    return f'''<nav class="crumb" aria-label="パンくず"><a href="/">ホーム</a><span>/</span><a href="/streaming/">配信者向け</a><span>/</span><span>{TITLE}</span></nav>
<section class="guide-hero"><div class="eyebrow">配信者向け · 無料 · OBS · Windows</div><h1>YouTube・Twitch・X に、<br>ボタン1つで同時配信。</h1><p class="lead">OBSの中に1枚のパネルを出して、YouTube（横・縦）・Twitch・Xへの配信をまとめて開始・終了。<br>3つのコメントも1列にまとめて、そのまま配信画面に出せます。</p><a class="button" href="{download}">ZIPをダウンロード（v{version}・約3MB）</a><p>Windows 11 x64 · OBS Studio · 有料ツール・APIキー不要</p>{shot}</section>
<nav class="page-nav" aria-label="ページの内容"><a href="#features">できること</a><a href="#setup">入れ方</a><a href="#x">Xのコメント</a><a href="#notes">注意点</a></nav>
<div class="guide-content">
<section class="content-section" id="features"><h2>できること</h2><ul class="feature-list">
<li>OBSの「カスタムブラウザドック」に配信まとめパネルを出します。配信開始・終了はボタン1つ（押し間違い防止の2回押し）。</li>
<li>YouTube横・YouTube縦（Aitum Vertical）・Twitch・Xを、それぞれランプで確認。ランプを2回押すと、その配信先だけ開始・停止できます。</li>
<li>使わない配信先は空のままでOK。「YouTubeとXだけ」のような使い方もできます。</li>
<li>Xへは横の配信と同じ映像をそのまま送るので、PCの負荷はほぼ増えません。Twitchは上限に合わせて別にエンコードします。</li>
<li>YouTube・Twitch・Xのコメントを、時間順に1列で表示。パネルで読めるほか、OBSのブラウザソースで配信画面にも出せます（背景は透明、YouTube / Twitch / X のマーク付き）。</li>
<li>ストリームキーもパネルから入れられます。2PC配信なら、ゲーム用PCのOBSからもコメント欄を表示できます。</li>
</ul></section>
<section class="content-section" id="setup"><h2>入れ方（最初の1回）</h2><ol class="steps">
<li><span><strong>ZIPを展開して置く</strong>フォルダごと、日本語や空白の入らない場所（例：<code>C:\\kiwi_stream_hub</code>）に置きます。</span></li>
<li><span><strong>OBSにスクリプトを追加</strong>ツール → スクリプト → ＋ で <code>kiwi_stream_hub.lua</code> を追加します。補助プログラムが自動で立ち上がります。</span></li>
<li><span><strong>WebSocketをオン</strong>ツール → WebSocketサーバー設定で有効にし、パスワードを確認します。</span></li>
<li><span><strong>パネルを出す</strong>ドック → カスタムブラウザドックで、URLに <code>http://127.0.0.1:18765/</code> を入れます。</span></li>
<li><span><strong>パネルで設定</strong>「⚙ 設定・ストリームキー」で、WebSocketのパスワード、YouTube・Twitchのチャンネル、使う配信先のキーを保存します。</span></li>
<li><span><strong>配信画面にコメント欄を置く（好みで）</strong>ブラウザソースを追加して <code>http://127.0.0.1:18766/overlay</code> を入れます。</span></li>
</ol><a class="button" href="{download}">ZIPをダウンロード</a><p>くわしい手順はZIPの中の <code>README.txt</code> にあります。ソースは<a href="{source}" rel="noopener noreferrer">GitHub</a>で公開しています（MIT License）。</p></section>
<section class="content-section" id="x"><h2>Xのコメントについて</h2><p>Xのコメントは、付属のChrome拡張（<code>kiwi_x_chat</code>）が X Live Studio のライブチャットを読み取って、コメント欄に送ります。APIキーは要りません。</p><ol class="steps">
<li><span><strong>拡張を読み込む</strong>Chromeで <code>chrome://extensions</code> を開き、デベロッパー モードをオンにして「パッケージ化されていない拡張機能を読み込む」から <code>kiwi_x_chat</code> フォルダを選びます。</span></li>
<li><span><strong>配信中はLive Studioを開いておく</strong>その配信の Live Studio のページを開いたままにします（裏に回してOK）。パネルに「X:受信中」と出れば届いています。</span></li>
</ol><p>Xへの配信は、Live Studioで配信枠を作って「Go Live」を押したときに公開されます（Xの仕様）。Xでライブ配信するには、Xの有料プランか、フォロワー1000人以上が必要です。</p></section>
<section class="content-section" id="notes"><h2>注意点</h2><ul class="feature-list">
<li>YouTubeのコメントはポップアウトのチャット欄と同じ仕組み、Xのコメントは Live Studio の画面から読み取っています。どちらも公式のAPIではないため、仕様が変わると読めなくなることがあります。</li>
<li>Xで削除したコメントは、削除した Live Studio のタブで消した分だけコメント欄からも消えます（完全ではありません）。</li>
<li>縦のYouTube配信には、OBSのプラグイン Aitum Vertical が別に必要です。Twitch・Xへの別エンコードは、NVIDIAのグラボならNVENC、それ以外はCPU（x264）で行います。</li>
<li>同じ配信先へほかのプラグイン（obs-multi-rtmp など）でも送っている場合は、二重に送らないよう、そちらの同期をオフにしてください。</li>
<li>YouTube・Twitch・Xの公式ツールではありません。各社とは関係ありません。</li>
</ul></section>
<section class="content-section" id="contact"><h2>うまく動かないときは</h2><p>フォルダの中の <code>kiwi_hub_helper.log</code> と、OBSのスクリプトログの内容（ストリームキーは伏せてください）を添えて、XのDMへどうぞ。</p><a class="button button-secondary" href="{contact}" rel="noopener noreferrer">Xで @kiwi_dori を開く ↗</a></section>
</div>'''
