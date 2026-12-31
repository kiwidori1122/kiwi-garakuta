"""Friends illustration: rank X archive interactions and draw a group picture in the browser."""

ROUTE = '/friends10/'
TITLE = 'なかよし10人イラスト'
DESCRIPTION = 'Xのアーカイブから、よく絡んだ人の上位10人を集計して、ちびキャラの集合イラストにする無料ツール。アーカイブはどこにも送らず、ブラウザーの中だけで処理します。登録不要。'


def content(settings):
    from render import esc, image
    contact = esc(settings['contact_url'])
    sample = image('/assets/screenshots/friends10.png', 'ちびキャラ11人の集合イラストの作例。名前は架空です', css='fr-sample-image', lazy=False)
    return f'''<nav class="crumb" aria-label="パンくず"><a href="/">ホーム</a><span>/</span><a href="/streaming/">配信者向け</a><span>/</span><span>{TITLE}</span></nav>
<div class="fr-page">
<section class="fr-hero" aria-labelledby="fr-heading"><div><p class="section-kicker">無料 · 登録不要 · PC・スマホ</p><h1 id="fr-heading">よく絡んだ10人を、<br>1枚のイラストに。</h1><p class="lead">Xのアーカイブを選ぶと、リプやメンションの多い10人を数えて、ちびキャラの集合イラストにします。</p><p><a href="#howto">使い方を見る</a></p></div>{sample}</section>
<section class="fr-start" id="start" aria-labelledby="fr-start-title"><h2 id="fr-start-title">つくる</h2>
<div class="fr-drop" id="fr-drop"><p><strong>XのアーカイブのZIPを選ぶ</strong><br><span>PCならここにドラッグでもOK。展開した data/tweets.js でも読めます。</span></p><button type="button" class="button" id="fr-pick">ファイルを選ぶ</button><input type="file" id="fr-file" accept=".zip,.js,application/zip" multiple hidden aria-label="XのアーカイブのZIP"></div>
<p class="fr-privacy">アーカイブはどこにも送りません。読むのはツイートとアカウント名のデータだけで、DMは開きません。</p>
<p class="fr-status" id="fr-status" role="status" aria-live="polite"></p>
<div class="fr-alt"><button type="button" class="button button-secondary" id="fr-manual">アーカイブなしで、名前を入れて作る</button><button type="button" class="button button-secondary" id="fr-demo">サンプルで見てみる</button></div>
<noscript><p class="notice">このツールを使うにはJavaScriptが必要です。</p></noscript></section>
<section class="fr-work" id="fr-work" aria-labelledby="fr-work-title" hidden><h2 id="fr-work-title" tabindex="-1">できたイラスト</h2>
<canvas id="fr-canvas" width="1600" height="900" role="img" aria-label="よく絡んだ人の集合イラスト"></canvas>
<div class="fr-actions"><button type="button" class="button" id="fr-save">画像を保存</button><button type="button" class="button button-secondary" id="fr-copy">画像をコピー</button><button type="button" class="button button-secondary" id="fr-share" hidden>画像を共有</button><a class="button button-secondary" id="fr-post" href="https://x.com/intent/post" target="_blank" rel="noopener noreferrer">Xの投稿画面を開く ↗</a></div>
<p class="fr-note" id="fr-done" role="status" aria-live="polite">Xの投稿画面には画像が自動で付きません。先に保存かコピーをして、貼り付けてください。</p>
<div class="fr-icons" id="fr-icons-box"><div><strong>本人のXアイコンを使う</strong><p>押すと、出ている人の@IDだけをアイコン取得サービス（FxEmbed、つながらないときはunavatar.io）に送ります。投稿の中身は送りません。</p><p class="fr-status" id="fr-icons-status" role="status" aria-live="polite"></p></div><button type="button" class="button" id="fr-icons">アイコンを取ってくる</button></div>
<div class="fr-options" id="fr-options">
<label class="fr-wide">タイトル<input type="text" id="fr-title" maxlength="40" autocomplete="off"></label>
<label id="fr-period-box">集計する期間<select id="fr-period"></select></label>
<label>背景<select id="fr-scene"></select></label>
<label id="fr-style-box" hidden>アイコンの使い方<select id="fr-style"><option value="icon">アイコンを顔にする</option><option value="chara">色だけもらってちびキャラ</option></select></label>
<label>名前の出し方<select id="fr-names"><option value="name">表示名</option><option value="handle">@ID</option><option value="none">出さない</option></select></label>
<div class="fr-checks"><label><input type="checkbox" id="fr-ranks" checked> 順位を出す</label><label><input type="checkbox" id="fr-counts"> 絡んだ回数を出す</label><label><input type="checkbox" id="fr-me" checked> 自分もまん中に入れる</label><label id="fr-rt-box"><input type="checkbox" id="fr-rt" checked> リポストも数える</label></div>
</div>
<h3>1人ずつ見た目を直す</h3><p class="fr-note">見た目は名前からの自動です。選んで、本人に寄せてあげてください。</p>
<div class="fr-people" id="fr-people"></div>
<div class="fr-editor" id="fr-editor"><canvas id="fr-portrait" width="360" height="440" role="img" aria-label="選んだ人のキャラクター"></canvas><div class="fr-fields">
<p class="fr-stats" id="fr-stats"></p>
<label class="fr-wide">名前<input type="text" id="fr-name" maxlength="50" autocomplete="off"></label>
<label class="fr-wide" id="fr-handle-box" hidden>XのID（アイコンを取るとき）<input type="text" id="fr-handle" maxlength="60" autocomplete="off" placeholder="@から始まるID"></label>
<div class="fr-looks" id="fr-looks"></div>
<div class="fr-actions"><button type="button" class="button button-secondary" id="fr-shuffle">おまかせで変える</button><button type="button" class="button button-secondary" id="fr-icon">アイコン画像を自分で選ぶ</button><input type="file" id="fr-icon-file" accept="image/*" hidden aria-label="使うアイコン画像"><button type="button" class="button button-secondary" id="fr-remove">この人を外す</button></div></div></div>
<p><button type="button" class="text-button" id="fr-restore" hidden>外した人を元に戻す</button></p></section>
<div class="guide-content">
<nav class="page-nav" aria-label="ページの内容"><a href="#howto">使い方</a><a href="#archive">アーカイブのもらい方</a><a href="#count">数え方</a><a href="#faq">よくある質問</a><a href="#notes">注意点</a></nav>
<section class="content-section" id="howto"><h2>使い方</h2><ol class="steps"><li><span><strong>アーカイブのZIPを選ぶ</strong>上の「ファイルを選ぶ」から、Xでもらったアーカイブを選びます。まだ持っていなければ「アーカイブなしで、名前を入れて作る」でも作れます。</span></li><li><span><strong>期間を決める</strong>「集計する期間」で年を選ぶと、その年の上位10人に変わります。タイトルも自由に書きかえられます。</span></li><li><span><strong>アイコンを入れる</strong>「アイコンを取ってくる」を押すと、Xのアイコンがキャラの顔になります。「アイコンの使い方」で、色だけもらったちびキャラにも変えられます。押さなくても作れます。</span></li><li><span><strong>1人ずつ直す</strong>並んだ顔を押すと、名前・髪型・耳・小物・服・表情・ポーズ・色を変えられます。のせたくない人は「この人を外す」で、次の順位の人と入れかわります。</span></li><li><span><strong>保存してXに投稿する</strong>「画像を保存」か「画像をコピー」をしてから「Xの投稿画面を開く」を押し、画像を付けて投稿します。</span></li></ol></section>
<section class="content-section" id="archive"><h2>アーカイブのもらい方</h2><ol class="steps"><li><span><strong>Xで申請する</strong>「設定とプライバシー」→「アカウント」→「データのアーカイブをダウンロード」を開き、パスワードなどで本人確認をして申請します。</span></li><li><span><strong>届くのを待つ</strong>準備ができるとXから通知が来ます。1日以上かかることが多いので、早めの申請がおすすめです。</span></li><li><span><strong>ZIPのまま選ぶ</strong>ダウンロードしたZIPを、展開せずにこのページで選びます。Xアプリの中で開いているときは、SafariやChromeで開き直してください。</span></li></ol></section>
<section class="content-section" id="count"><h2>数え方</h2><ul><li>リプライ3点、引用2点、メンション1点、リポスト1点の合計で順位を決めます。1つの投稿で同じ人は1回だけ数えます。</li><li>アーカイブに入っているのは自分の投稿だけです。相手から届いたリプや、いいね、DMは数えていません。</li><li>アーカイブに名前も@IDも残っていない相手は、誰か分からないので外しています。</li><li>消した投稿は数に入りません。表示名は、絡んだときの名前になることがあります。</li></ul></section>
<section class="content-section faq" id="faq"><h2>よくある質問</h2><details><summary>アーカイブを読ませて大丈夫ですか？</summary><p>ZIPはこのブラウザーの中だけで開き、どこにも送りません。中で読むのは、投稿とアカウント名のファイルだけです。DMやメールアドレスは使いません。</p></details><details><summary>思っていた順位とちがいます</summary><p>数えているのは自分から送った分だけです。相手からたくさんリプをもらっていても、数には入りません。リポストが多い人が上に来るときは「リポストも数える」を外してみてください。</p></details><details><summary>アイコンが取れない人がいます</summary><p>アカウントが消えている、IDが変わっている、取得サービスが止まっている、などが考えられます。その人を選んで「アイコン画像を自分で選ぶ」から入れられます。</p></details><details><summary>スマホでZIPを選べません</summary><p>Xアプリの中ではなく、SafariやChromeでこのページを開いてください。ZIPが大きくて読めないときは、PCで試してください。</p></details></section>
<section class="content-section" id="notes"><h2>注意点</h2><ul><li>絵はこのページのプログラムが描いています。生成AIは使っていません。</li><li>できた画像は、自由にXや配信で使ってください。名前やアイコンを出されたくない人がいるかもしれないので、気になるときは外すか「出さない」にしてください。</li><li>アイコンの絵は、本人や描いた人のものです。載せてよいか気になるときは「色だけもらってちびキャラ」にしてください。取得には <a href="https://github.com/FxEmbed/FxEmbed" rel="noopener noreferrer">FxEmbed ↗</a> と <a href="https://unavatar.io/" rel="noopener noreferrer">unavatar.io ↗</a> を使っています。どちらもXの公式サービスではないので、止まっていることがあります。</li><li>直した見た目は保存されません。ページを閉じる前に画像を保存してください。</li></ul></section>
<section class="content-section" id="contact"><h2>うまく動かないときは</h2><p>表示された文と、使っている端末を添えて、XのDMへどうぞ。アーカイブのZIPは送らないでください。</p><a class="button button-secondary" href="{contact}" rel="noopener noreferrer">Xで @kiwi_dori を開く ↗</a></section>
</div></div>'''
