"""Stream timer: OBS browser-source timer (setup page + overlay)."""

ROUTE = '/stream-timer/'
TITLE = '作業・耐久タイマー'
DESCRIPTION = '作業時間や耐久配信の残り時間を、配信画面に大きく出せる無料のOBS用タイマー。設定ページで作ったURLを貼るだけ。インストールも登録もいりません。背景は透明です。'
SETUP = '/assets/stream-timer/setup.html'


def content(settings):
    from render import esc, image
    contact = esc(settings['contact_url'])
    shot = image('/assets/screenshots/stream-timer.png', '作業時間のタイマーを、配信画面に重ねた表示例', css='shot', lazy=False)
    return f'''<nav class="crumb" aria-label="パンくず"><a href="/">ホーム</a><span>/</span><a href="/streaming/">配信者向け</a><span>/</span><span>{TITLE}</span></nav>
<section class="guide-hero"><div class="eyebrow">配信者向け · 無料 · OBS</div><h1>作業時間も、耐久の残りも、<br>画面に大きく。</h1><p class="lead">経過時間のタイマーと、残り時間のタイマーを出せる、OBS用のブラウザソースです。<br>URLを作ってOBSに貼るだけ。インストールも登録もいりません。</p><a class="button" href="{SETUP}">設定ページを開いてURLを作る</a><p>OBS Studio · Windows / Mac · 広告なし</p>{shot}</section>
<nav class="page-nav" aria-label="ページの内容"><a href="#features">できること</a><a href="#setup">使い方</a><a href="#control">配信中の操作</a><a href="#notes">注意点</a></nav>
<div class="guide-content">
<section class="content-section" id="features"><h2>できること</h2><ul class="feature-list"><li>「経過時間」（作業・配信時間）と「残り時間」（耐久・時間制限）を選べます。</li><li>残り時間が0になったら、好きな文字と紙吹雪を出せます。</li><li>見出し、字体、文字の色と大きさ、フチどり、うしろの板を変えられます。</li><li>背景は透明。ゲーム画面の上にそのまま重ねられます。</li><li>OBSを開き直したりシーンを切り替えたりしても、30分以内なら続きから数えます（時間は変えられます）。</li></ul></section>
<section class="content-section" id="setup"><h2>使い方</h2><ol class="steps">
<li><span><strong>設定ページでURLを作る</strong><a href="{SETUP}">設定ページ</a>で種類や見た目を選んで「URLをコピー」を押します。</span></li>
<li><span><strong>OBSに貼る</strong>「ソース」の＋ →「ブラウザ」を追加し、URL欄を全部消してから貼ります。幅900・高さ300がおすすめです。</span></li>
<li><span><strong>好きな場所に置く</strong>OBSの画面に出たら、そのまま時間が動き始めます。ドラッグして置く場所を決めます。</span></li>
</ol></section>
<section class="content-section" id="control"><h2>配信中の操作</h2><p>OBSでこのソースを右クリック →「対話」を開き、その中で操作します。</p><ul><li>クリック：一時停止／再開</li><li>Rキー：最初からやり直し</li><li>↑↓キー：1分ずらす</li></ul></section>
<section class="content-section" id="notes"><h2>注意点</h2><ul><li>「配信開始を押したらスタート」は、OBSのバージョンが古いと動かないことがあります。そのときは「OBSに表示されたら」を選び、配信の直前にRキーを押してください。</li><li>設定はURLの中に入り、時間の続きはOBSの中だけに保存します。字体はGoogle Fontsから読み込みます。</li></ul></section>
<section class="content-section" id="contact"><h2>うまく動かないときは</h2><p>困ったことや、ほしい機能があれば、XのDMへどうぞ。</p><a class="button button-secondary" href="{contact}" rel="noopener noreferrer">Xで @kiwi_dori を開く ↗</a></section>
</div>'''
