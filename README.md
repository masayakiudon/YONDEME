# YONDEME

端末にある文書を、軽快に読むための Markdown ビューアです。Markdown・TXT・JSON・CSV・TSV を開けます。

**[ブラウザで開く](https://masayakiudon.github.io/YONDEME-web/) · [アプリをダウンロード](https://github.com/masayakiudon/YONDEME/releases/latest)**

## 主な機能

- **Markdown を読む**　見出し、段落、箇条書き、引用、リンク、画像、表、コードブロックなどをプレビューできます。SVG 画像にも対応しています。
- **長い文書をたどる**　スクロール中も、読んでいる章や節の見出しを画面上部に表示できます。文書内検索で目的の箇所に移動できます。配色や表示倍率も選べます。
- **表を読む・編集する**　CSV・TSV を表で開けます。Markdown の表と同じように、横スクロールと画面幅に収める表示を選べます。設定を有効にすると、CSV・TSV のセルをプレビュー上で編集できます。
- **コードや図を読む**　コードブロックを言語に応じて色分けします。脚注や注意枠、LaTeX の数式、Mermaid・WaveDrom・Vega-Lite の図やグラフも表示できます。
- **複数の文書を開く**　タブで文書を切り替えられます。ほかのアプリで変更した内容は、更新ボタンで読み直せます。
- **原文を編集・保存する**　ソースを編集して、上書き保存や別名保存ができます。PC ではソースとプレビューを左右に並べ、スクロールを連動させて見比べられます。
- **プレビューを書き出す**　表示範囲や文書全体を PNG 画像に、文書全体を A4 の PDF に保存できます。

[操作ガイド](docs/user-guide.md) · [対応記法とサンプル](docs/markdown-preview.md) · [シンタックスハイライトの言語定義を追加](docs/syntax/README.md) · [Vega-Lite の作例](docs/vega-lite-examples.md)

## 画面イメージ(Mac)
| ウインドウイメージ | 文書全体の表示例 |
| --- | --- |
|![ウインドウ](./docs/images/screenshot_yondeme_v1.10.0_window.png)<br>左カラムに開いている文書一覧、右に文書の内容。この例ではソースとプレビューを左右分割表示していますが、それぞれ単独で表示が可能です|![エクスポート画像](./docs/images/screenshot_yondeme_v1.10.0_document-preview.png)<br>Markdown標準の記法に加え、NOTEやWavedrom,Mermeid,Vega-Lite,LaTeXなどの拡張書式にも一部対応しています。また、コードブロック内は任意のsyntax highlightが可能です|


## インストールと動作環境

| 環境 | 動作環境・入手方法 | 空き容量の目安 |
| --- | --- | --- |
| macOS | Apple Silicon / Intel 共通の DMG | 100 MB |
| Windows | Windows 10 / 11（x64）、WebView2 Runtime。インストーラー入り ZIP | 100 MB（WebView2 未導入時は追加で必要） |
| Android | Android 7.0 以降（arm64）。APK は約20 MB | 100 MB |
| iPadOS | 一般配布は Web / PWA。ネイティブ版は iPadOS 15 以降の開発ビルド | Web / PWA と同じ |
| Web / PWA | 対応ブラウザーで開く。対応端末ではホーム画面に追加可 | 30 MB |

空き容量は通常利用時の目安で、文書や下書きは含みません。[インストールの注意点](docs/user-guide.md#インストール)も参照してください。

## 使い方

1. **ファイルを開く**で端末上の文書を選びます。空の文書は**新規作成**から作れます。
2. **Preview** で読み、**Source** で原文を編集します。虫眼鏡、または `Cmd/Ctrl + F` で文書内を検索できます。
3. 変更を反映するには**保存**、コピーを残すには**名前をつけて保存**を選びます。

> [!NOTE]
> 下書きは端末に残ります。元のファイルを書き換えるのは明示的に保存したときだけです。保存先の再指定が必要な場合は、保存画面で選べます。

Mac・Windows版では、再起動後も復元したタブで「Reload」を使えます。アクセスの再確認が必要な場合は、表示されたパスを確認して「はい」を押すと読み直せます。

## 試験的な機能

端末内の英語→日本語翻訳は初期設定でオフです。設定 → **試験的な機能** → **翻訳機能を有効化する** にチェックを入れると、対応環境のツールバーに翻訳ボタンが現れます。訳文は Preview のみに表示し、原文は変更しません。精度は端末・文書によって異なります。初回は言語モデルの取得に通信と追加の空き容量が必要です（Windows ではモデルだけで約253 MB）。[対応環境と利用方法](docs/user-guide.md#端末内で翻訳試験的な機能)

## 開発する

```bash
# 開発用 Web サーバーを起動
npm ci
npm run dev
```

[開発・ビルド・公開の手順](docs/development.md) · [対応環境と制限](docs/platform-compatibility.md) · [変更履歴](ChangeLog.md)
