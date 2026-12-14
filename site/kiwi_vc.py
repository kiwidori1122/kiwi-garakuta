"""Kiwi-VC (realtime AI voice changer pack) page."""
import re
from html import escape
from urllib.parse import parse_qs, urlsplit

from render import image

ROUTE = '/kiwi-vc/'
TITLE = 'Kiwi-VC（リアルタイムAIボイスチェンジャー）'
DESCRIPTION = 'RVCのモデル（.pth / .index）をTensorRTで動かす、無料のリアルタイムAIボイスチェンジャー。モデル変換器と、2台目のPC用のLANレシーバーもセット。Windows・NVIDIA GPU向け。'
SCREENSHOT = '/assets/screenshots/kiwi-vc.png'
SCREENSHOT_ALT = 'Kiwi-VC リアルタイムAIボイスチェンジャーのタイトル画像'


def _esc(value):
    return escape(str(value), quote=True)


def video_url(value):
    if not value:
        return ''
    url = urlsplit(value)
    if url.scheme == 'https' and url.netloc == 'youtu.be':
        video_id = url.path.removeprefix('/')
    elif url.scheme == 'https' and url.netloc in {'youtube.com', 'www.youtube.com', 'm.youtube.com'} and url.path == '/watch':
        candidates = parse_qs(url.query).get('v', [])
        video_id = candidates[0] if len(candidates) == 1 else ''
    else:
        video_id = ''
    if not re.fullmatch(r'[A-Za-z0-9_-]{11}', video_id):
        raise ValueError('Set kiwi_vc.youtube_url to a YouTube watch or share URL')
    return video_id


def manual_url(value):
    if not value:
        return ''
    url = urlsplit(value)
    if not (value.startswith('/') and not value.startswith('//')) and not (url.scheme == 'https' and url.netloc):
        raise ValueError('Set kiwi_vc.manual_url to a site path or an https URL')
    return value


def content(settings):
    config = settings['kiwi_vc']
    version = config['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('Invalid Kiwi-VC version')
    expected = f'https://github.com/kiwidori1122/kiwi-garakuta/releases/download/kiwi-vc-v{version}/Kiwi-VC_v{version}_win64.zip'
    if config['download_url'] != expected:
        raise ValueError('Kiwi-VC download_url must point to its GitHub release')
    size = int(config['bytes'])
    digest = config['sha256'].lower()
    if size <= 0 or not re.fullmatch(r'[0-9a-f]{64}', digest):
        raise ValueError('Set kiwi_vc.bytes and kiwi_vc.sha256')
    download = _esc(config['download_url'])
    contact = _esc(settings['contact_url'])
    size_label = f'約{size / 1_000_000:,.0f}MB'
    shot = image(SCREENSHOT, SCREENSHOT_ALT, css='shot', lazy=False)
    video_id = video_url(config.get('youtube_url', ''))
    if video_id:
        video = f'''<a class="button" href="https://www.youtube.com/watch?v={video_id}" rel="noopener noreferrer">YouTubeで紹介動画を見る ↗</a>'''
    else:
        video = '<p>紹介動画は準備中です。公開したら、このページで見られるようにします。</p>'
    manual = manual_url(config.get('manual_url', ''))
    manual_link = f'<a class="button button-secondary" href="{_esc(manual)}">説明書を開く</a>' if manual else ''
    return f'''<nav class="crumb" aria-label="パンくず"><a href="/">ホーム</a><span>/</span><a href="/streaming/">配信者向け</a><span>/</span><span>Kiwi-VC</span></nav>
<section class="guide-hero"><div class="eyebrow">配信者向け · 無料 · Windows · NVIDIA GPU</div><h1>好きな声で、しゃべる。<br>軽くて速いAIボイチェン。</h1><p class="lead">RVCの声モデル（.pth / .index）を、NVIDIAのTensorRTで動かすリアルタイムボイスチェンジャーです。<br>モデル変換器と、2台目のPCで声を受けるレシーバーもいっしょに入っています。</p><a class="button" href="{download}">ZIPをダウンロード（v{_esc(version)}・{size_label}）</a><p>Windows 10 / 11 x64 · NVIDIA GeForce GTX 16 / RTX 20〜50 シリーズ · 本体はずっと無料</p>{shot}</section>
<nav class="page-nav" aria-label="ページの内容"><a href="#video">紹介動画</a><a href="#whatsnew">v1.1.0の変更点</a><a href="#features">できること</a><a href="#requirements">動作環境</a><a href="#setup">入れ方</a><a href="#lan">2台のPCで使う</a><a href="#notes">注意点</a><a href="#faq">よくある質問</a></nav>
<div class="guide-content">
<section class="content-section" id="video"><h2>紹介動画</h2>{video}</section>
<section class="content-section" id="whatsnew"><h2>v1.1.0の変更点</h2><ul class="feature-list">
<li><strong>音質版エンジンに対応しました。</strong>過去1.5秒ぶんの声を見ながら変換するので、声のつながりが自然になります。40kHzのモデルは、変換するときに音質版エンジンも作ります。</li>
<li>v1.0.0で変換したモデル（スロット）も、そのまま今まで通りの高速形式で使えます。音質版で使いたいときは、元の .pth をもう一度変換してください。</li>
<li>初回起動のときにモデルを自動で読み込むようにしました。モデルがないときは案内を出します。</li>
<li>プリセットを短い方に変えたとき、遅延が正しく短くならなかったのを直しました。起動時の紛らわしいエラー表示と、使っているエンジン名の表示も直しました。</li>
</ul></section>
<section class="content-section" id="features"><h2>できること</h2><ul class="feature-list">
<li>マイクの声を、選んだ声モデルの声にリアルタイムで変換します。出力をVB-CABLEなどに向ければ、Discordや配信ソフトでそのまま使えます。</li>
<li>RVCの .pth と .index を、付属の変換器でKiwi-VC用に変換して使います。ダブルクリックかドラッグ＆ドロップで、1モデル数分です。40kHzのモデルは、高速形式と音質版の2つのエンジンを作ります。</li>
<li>プリセットは「低遅延」「標準」「高音質」の3つ。音質版エンジンで、RTX 3060の「標準」はだいたい150msくらい、「低遅延」は約115ms、「高音質」は約190msです（実測）。高速形式は約10ms短くなります（アプリ表示の推定値で、オーディオ機器の遅延は含みません）。</li>
<li>ふだんはシンプルな画面。右上の「🔧 詳細表示」で、A/Bテスト・耳でチューニング・遅延の内訳などが出ます。</li>
<li>「AI自動チューニング」は、録音した自分の声をAIが採点しながら、合う設定を探します。</li>
<li>変換した声をLANで別のPCに送れます。2台目のPC用のレシーバーには、BGM・効果音・咳ミュートも付いています。</li>
</ul></section>
<section class="content-section" id="requirements"><h2>動作環境</h2><ul class="feature-list">
<li>Windows 10 / 11（64bit）</li>
<li>NVIDIA GeForce GTX 16 / RTX 20・30・40・50 シリーズ（VRAM 6GB以上推奨）と、新しめのNVIDIAドライバー。<strong>AMD・IntelのGPUでは動きません。</strong></li>
<li>仮想オーディオデバイス（VB-CABLEなど。各自で入れてください）</li>
<li>初回セットアップのときに、インターネット接続と約20GBの空き容量（変換やエンジン作成に使うApplioを、公式の配布元から入れます）</li>
<li>変換したモデル1つにつき約700MB</li>
<li>動作を確認したGPU：GeForce RTX 4060 8GB、GeForce RTX 3060 12GB</li>
</ul></section>
<section class="content-section" id="setup"><h2>入れ方（最初の1回）</h2><ol class="steps">
<li><span><strong>ZIPを展開して置く</strong>日本語やスペースを含まない場所（例：<code>C:\\Kiwi-VC_v{_esc(version)}_win64</code>）にフォルダごと置きます。</span></li>
<li><span><strong>セットアップ</strong><code>Kiwi-VC\\setup.bat</code> を実行します。Applioの導入とこのPC用のエンジン作成で、初回は15〜40分ほどかかります。止まったら、もう一度実行すると続きから再開します。</span></li>
<li><span><strong>声モデルを変換</strong><code>Kiwi-VC\\converter\\run_converter.bat</code> に .pth と .index をドラッグ＆ドロップします。<code>Kiwi-VC\\models</code> にスロットができます。</span></li>
<li><span><strong>起動して選ぶ</strong><code>Kiwi-VC\\voice_changer\\run.bat</code> で起動し、左の「モデル選択」でスロットを選びます。</span></li>
<li><span><strong>オーディオ開始</strong>入力マイクと出力（VB-CABLEなど）を選んで「オーディオ開始」。音が途切れるときは、プリセットを「標準」か「高音質」にしてください。</span></li>
</ol><a class="button" href="{download}">ZIPをダウンロード</a><p>くわしい手順は、ZIPの中の <code>はじめにお読みください.txt</code> にあります。使う前に <code>利用規約.txt</code> も読んでください。</p>{manual_link}</section>
<section class="content-section" id="lan"><h2>2台のPCで使う</h2><p>変換するPCと、通話・配信するPCを分けたいときに使います。</p><ol class="steps">
<li><span><strong>受ける側</strong>「レシーバー 2台目のPC用」フォルダを配信用のPCに置き、<code>lan_receiver_gui.exe</code> を起動して、出力先（ふつうは CABLE Input）を選びます。</span></li>
<li><span><strong>送る側</strong>Kiwi-VCを <code>run_lan.bat</code> で起動し、受ける側のPCのIPアドレスとポート 6980 を入れます。</span></li>
</ol><p>初回はWindowsファイアウォールの確認が出ます。プライベートネットワークで許可してください（UDP 6980）。</p></section>
<section class="content-section" id="notes"><h2>注意点</h2><ul class="feature-list">
<li><strong>声のモデルは入っていません。</strong>自分で用意したモデルか、利用条件で使用が許されているモデルを使ってください。</li>
<li>他人の声を使うときは、その声の本人（または権利者）の許可が必要です。なりすまし・詐欺・嫌がらせなどには使わないでください（利用規約 第2条）。</li>
<li>コード署名をしていないので、初回起動時に「WindowsによってPCが保護されました」と出ることがあります。「詳細情報」→「実行」で起動できます。心配な場合は使わないでください。</li>
<li>録音・変換した音声やモデルを作者に送ることはありません。通信するのは、セットアップ時のApplioの取得、AI自動チューニングの採点用モデルの取得、LAN送信をオンにしたとき、「♥ 応援」を押したときだけです。</li>
<li>無料・無保証です。サポートは任意なので、返事ができないこともあります。</li>
<li>本体はこの先もずっと無料です。有料になるとしたら、追加分だけです。</li>
</ul></section>
<section class="content-section faq" id="faq"><h2>よくある質問</h2>
<details><summary>AMDやIntelのGPUで使えますか？</summary><p>使えません。NVIDIAのTensorRTで動かしているため、NVIDIAのGPUが必要です。</p></details>
<details><summary>変換した声を配信や動画で使っていいですか？</summary><p>利用規約の第2条を守る限り、商用・非商用を問わず使えます。クレジットは要りません（書いてもらえるとうれしいです）。</p></details>
<details><summary>v1.0.0で変換したモデルは使えますか？</summary><p>使えます。<code>Kiwi-VC\\models</code> のスロットのフォルダを、新しい <code>Kiwi-VC\\models</code> にコピーしてください（高速形式で動きます）。音質版で使いたいときは、元の .pth をもう一度変換してください。</p></details>
<details><summary>GPUやドライバーを替えたら動かなくなりました</summary><p><code>Kiwi-VC\\converter\\setup_engines.bat</code> で、このPC用のエンジンを作り直してください。</p></details>
</section>
<section class="content-section" id="contact"><h2>うまく動かないときは</h2><p>GPUの名前、行った操作、表示されたエラーを添えて、XのDMへどうぞ。画面を送るときは、個人名やファイルの場所が写っていないか確認してください。</p><a class="button button-secondary" href="{contact}" rel="noopener noreferrer">Xで @kiwi_dori を開く ↗</a>
<details class="file-details"><summary>配布ファイルの情報・SHA-256</summary><dl><dt>ファイル名</dt><dd>Kiwi-VC_v{_esc(version)}_win64.zip</dd><dt>サイズ</dt><dd>{size:,} bytes</dd><dt>SHA-256</dt><dd><code>{digest}</code></dd></dl><p>GitHub Releasesで配布しています。SHA-256はZIP全体の照合に使えます。</p></details></section>
</div>'''
