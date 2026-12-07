きうい背景消し 0.1.1

■ 使い方
ZIPをすべて展開し、KiwiBackground.exeを起動します。
「画像を選ぶ」でPNG・JPEG・WebP・BMPを選び、「背景を消して保存」で保存先を指定します。
画像はPC内で処理します。モデルは同梱済みで、ネット接続やアカウント登録は不要です。
透明PNG、背景色を付けたPNG、白黒マスクを選べます。輪郭をくっきりさせる、透明な余白を切り詰める設定もあります。
複数枚を選ぶと順番に処理します。もとの画像は変更しません。同名の保存画像があれば番号を付けます。
途中で中止した場合も、すでに保存された画像は残ります。
KiwiBackgroundWorker.exeと_internalは処理に必要です。移動・削除しないでください。

■ 対応と制限
Windows 11 x64用。1回100枚まで、1枚40 MB・2000万画素まで。アニメーションは対象外です。
軽量U2NetpモデルのCPU処理です。GPU専用の設定や追加ダウンロードはありません。
髪の毛、ガラス、主役と背景が似た色の写真、複雑な背景では、切り抜きに失敗する場合があります。
細かな手動修正、別モデル選択、rembgの全コマンド、HTTPサーバー、動画・カメラ入力、アルファマッティングには対応していません。
PNGは撮影情報などの元メタデータを引き継がず保存します。画面の市松模様は透明部分の表示用です。
容量が不足している場所や権限のない場所には保存できません。

■ 元ツールとライセンス
rembgのU2Netp前処理・推論をもとにした非公式GUIです。rembgの公式配布ではありません。
https://github.com/danielgatis/rembg
U2NetpモデルはU-2-Netに由来し、rembg公式リリースのONNX版を使用しています。
https://github.com/xuebinqin/U-2-Net
rembgはMIT、U-2-NetはApache-2.0。各ライセンスと依存ソフトの通知を同梱しています。
詳しくはTHIRD-PARTY-NOTICES.txtとlicensesフォルダーをご覧ください。

■ お問い合わせ
https://x.com/kiwi_dori のDMへお寄せください。
ソース：https://github.com/kiwidori1122/kiwi-garakuta/tree/main/apps/kiwi-background
