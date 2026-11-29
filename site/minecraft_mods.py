"""Minecraft Java Edition mod catalog and the Stock Compass guide."""

import re

from kiwi_helper import DESCRIPTION as HELPER_DESCRIPTION
from kiwi_helper import HERO_IMAGE as HELPER_IMAGE
from kiwi_helper import ROUTE as HELPER_ROUTE
from kiwi_helper import TITLE as HELPER_TITLE
from render import esc, icon, image

ROUTE = '/minecraft-mods/'
TITLE = 'Minecraft MOD'
COMPASS_ROUTE = '/stock-compass/'
COMPASS_TITLE = '倉庫コンパス'
COMPASS_DESCRIPTION = '近くのチェストや樽の中身をまとめて検索し、最寄りの保管先を探せるMinecraft Java版のMODです。'
SCREENSHOT = '/assets/screenshots/stock-compass-public.png'
SCREENSHOT_ALT = '倉庫コンパスの検索画面。小麦21個が1か所、鉄インゴット49個が2か所にあると表示されている'
MARKER_SCREENSHOT = '/assets/screenshots/stock-compass-marker.png'


def mod_card(route, name, description, screenshot, version):
    slug = route.strip('/')
    return f'''<article class="tool-card"><a href="{route}" class="card-link" aria-labelledby="mod-{slug}">
<div class="card-screen">{image(screenshot, '', css='card-image')}</div>
<div class="card-body"><h3 id="mod-{slug}">{esc(name)}</h3><p>{esc(description)}</p>
<div class="tool-tags"><span>Minecraft 26.3</span><span>NeoForge</span></div>
<div class="card-bottom"><span>JAR · v{esc(version)}</span><span class="card-more">詳細・ダウンロード {icon('arrow')}</span></div></div></a></article>'''


def index(site):
    cards = ''.join((
        mod_card(HELPER_ROUTE, HELPER_TITLE, HELPER_DESCRIPTION, HELPER_IMAGE, site.settings['kiwi_helper']['version']),
        mod_card(COMPASS_ROUTE, COMPASS_TITLE, COMPASS_DESCRIPTION, SCREENSHOT, site.settings['stock_compass']['version']),
    ))
    description = 'Minecraft Java Edition 26.3用のMOD一覧。お手伝いさんbotと、チェストの中身を探せる倉庫コンパスを配布しています。'
    body = f'''<nav class="crumb" aria-label="パンくず"><a href="/">ホーム</a><span>/</span><span>{TITLE}</span></nav>
<section class="category-hero"><h1>{TITLE}</h1><p class="lead">畑や整地を相棒に任せたり、倉庫にしまった素材を探したり。<br>Minecraft Java Editionで使える無料MODです。</p></section>
<section class="catalog-section" aria-labelledby="mods-title"><div class="section-heading"><h2 id="mods-title">MOD一覧</h2></div>
<div class="tool-grid minecraft-mod-grid">{cards}</div></section>'''
    return site.page(TITLE, description, body, ROUTE)


def compass(site):
    config = site.settings['stock_compass']
    version = config['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('Invalid Stock Compass version')
    filename = f'kiwistockfinder-{version}.jar'
    address = config['download_url']
    expected = f'https://github.com/kiwidori1122/kiwi-garakuta/releases/download/kiwi-stock-compass-v{version}/{filename}'
    if address != expected:
        raise ValueError('Stock Compass download must match the configured release version')

    body = f'''<nav class="crumb" aria-label="パンくず"><a href="/">ホーム</a><span>/</span><a href="{ROUTE}">{TITLE}</a><span>/</span><span>{COMPASS_TITLE}</span></nav>
<section class="tool-hero"><div><div class="eyebrow">{icon('minecraft')}{TITLE}</div><h1>{COMPASS_TITLE}</h1>
<p class="lead">倉庫にしまった素材を、名前で探せます。<br>近くのチェストや樽に何個あるか数えて、最寄りの保管先に目印を付けます。</p></div>
<aside class="download-panel" id="download" aria-label="ダウンロード"><div class="download-meta"><strong>無料</strong><span>v{esc(version)}</span></div>
<p>Minecraft Java版 26.3 · NeoForge 26.3.0.118 · Java 25</p>
<a class="button download-button" href="{esc(address)}" rel="noopener noreferrer">{icon('download')}MODをダウンロード（JAR）</a>
<p class="filename">{esc(filename)}</p><a href="#install">導入手順 {icon('arrow')}</a>
<small><a href="{esc(address + '.sha256')}" rel="noopener noreferrer">SHA-256をダウンロード</a></small></aside></section>
<nav class="page-nav" aria-label="このページの内容"><a href="#screens">動作画面</a><a href="#install">導入方法</a><a href="#start">使い方</a><a href="#range">検索範囲</a></nav>
<div class="guide-content">
<section class="content-section" id="screens"><h2>動作画面</h2>
{site.shot(SCREENSHOT, SCREENSHOT_ALT, lazy=False)}
{site.shot(MARKER_SCREENSHOT, '鉄インゴットの最寄りのチェストの上に金色の粒子が表示されている')}</section>
<section class="content-section" id="install"><h2>導入方法</h2><ol class="steps">
<li><span><strong>NeoForgeを用意する</strong>Minecraft Java Edition 26.3、<a href="https://projects.neoforged.net/neoforged/neoforge" rel="noopener noreferrer">NeoForge 26.3.0.118</a>、Java 25を使います。</span></li>
<li><span><strong>JARを <code>mods</code> フォルダーに入れる</strong>ダウンロードしたJARをそのまま入れて起動します。マルチプレイではサーバーと参加者全員のクライアントに同じJARを入れてください。</span></li></ol></section>
<section class="content-section" id="start"><h2>使い方</h2><ol class="steps">
<li><span><strong>倉庫コンパスを作る</strong>作業台でコンパス・銅インゴット・チェストを各1個組み合わせます。置く順番や位置は自由です。</span></li>
<li><span><strong>倉庫の中身を探す</strong>倉庫コンパスを手に持ち、空中に向けて右クリックします。アイテム名や <code>minecraft:wheat</code> のようなIDで探せます。一覧に合計数と保管先の数が表示されます。</span></li>
<li><span><strong>最寄りの保管先を見つける</strong>探したいアイテムを選ぶと、座標が表示され、収納の上に金色のパーティクルが約12秒間出ます。</span></li></ol></section>
<section class="content-section" id="range"><h2>検索範囲</h2>
<p>プレイヤーから上下を含めて24ブロック以内にある、読み込み済みの通常チェスト、トラップチェスト、樽を検索します。ラージチェストは1か所として数えます。鍵付きの収納、未開封の戦利品が入った収納、ふたが塞がったチェスト、スポーン保護で操作できない収納は検索対象から外れます。</p>
<p>倉庫コンパスは単体でも使えます。<a href="{HELPER_ROUTE}">{HELPER_TITLE}</a>と一緒に入れると、botが倉庫にしまった素材も同じように探せます。</p></section>
</div>
<section class="download-again" aria-label="配布ファイル"><div><strong>{COMPASS_TITLE}</strong><p>v{esc(version)} · Minecraft Java版 26.3 · JAR</p></div>
<a class="button" href="{esc(address)}" rel="noopener noreferrer">{icon('download')}MODをダウンロード（JAR）</a></section>'''
    return site.page(COMPASS_TITLE, COMPASS_DESCRIPTION, body, COMPASS_ROUTE)
