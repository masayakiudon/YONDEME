# Markdown プレビューの拡張記法

以下の機能はプレビューだけに適用され、Source の原文は変わりません。数式と図は端末内で描画し、入力を外部サービスに送信しません。

## 脚注と注意枠

```markdown
本文から補足を参照します。[^details]

[^details]: 脚注には **Markdown の書式**も使えます。

> [!NOTE]
> ここに補足を書きます。

> [!WARNING]
> この操作は元に戻せません。
```

脚注番号にマウスを重ねるか、タッチ画面でタップすると、その場で脚注を読めます。タッチでは枠の外をタップすると閉じます。マウスで番号をクリックするかタッチ時に「脚注へ移動」を押すと文書末尾の注へ移動し、↩ で元の参照へ戻ります。注意枠は `NOTE`、`TIP`、`IMPORTANT`、`WARNING`、`CAUTION` に対応します。

## LaTeX 数式

本文中は `$…$`、独立した数式は `$$…$$` で囲みます。数式だけを表示する機能で、TeX 文書全体や TikZ は実行しません。

```markdown
二乗和は $x^2 + y^2$ です。

$$
\int_{0}^{1} x^2 \, dx = \frac{1}{3}
$$
```

## 図・データグラフ

Markdown のコードフェンスに言語名を書きます。横幅の広い図は図の枠内で横スクロールできます。対応外や不正な入力はプレビューで元のコードを表示します。

### Mermaid

最初の対応範囲はフローチャート（`flowchart` / `graph`）とシーケンス図（`sequenceDiagram`）です。JavaScript、HTML ラベル、クリック操作や文書内からの設定変更は有効にしません。

```mermaid
flowchart LR
  A[受付] --> B[確認]
  B --> C[完了]
```

### WaveDrom

`signal` を使ったタイミング図に対応します。標準の WaveJSON と同様、キーの引用符を省略したり、シングルクォートを使ったりできます。レジスター図・独自スキンには対応しません。

```wavedrom
{ signal: [
  { name: 'clk',  wave: 'p......' },
  { name: 'data', wave: 'x.345x.', data: ['A', 'B', 'C'] }
] }
```

### Vega-Lite

[測定点付きの折れ線と、スライダーで動くColor Dodge曲線のサンプル](vega-lite-examples.md)

- `data.values` に1〜300行のデータを指定します。`bar`、`line`、`point`、`area` に対応しています。棒のグループ分けには `xOffset`、折れ線の測定点には `mark.point: true` を使います。
- 階段状の折れ線は `mark.interpolate` に `step-after`、`step-before`、`step` を指定します。`mark.point` は `{"filled":true,"size":45}` の形式でも指定できます。`encoding.detail` で系列を分けられます。
- 日付軸には `axis.format`（例 `%-m/%-d`）、数値軸には `tickMinStep` と最大256個の `values` を指定できます。目盛りを残して5の倍数だけに数字を付けるには `labelExpr` に `datum.value % 5 == 0 ? datum.label : ''` を指定します。正の整数で間隔を変更できます。任意の式は実行しません。
- 軸のタイトル・ラベル角度・目盛り・グリッド、数値範囲、系列色（6桁のカラーコード）、凡例の位置、タイトルとサブタイトルを指定できます。系列色はカテゴリの並び順に適用されます。
- カテゴリごとに図を分ける場合は、`facet` に分類フィールド、`spec` に各パネルの図、`columns` に列数を指定します。3つとも同じ階層です。最大12パネル、合計1,200行まで。軸の目盛り数は `axis.tickCount`、系列色の順番は `color.scale.domain` と `range` で指定できます。
- 数式のグラフには `data.sequence`（正の刻み、終了値を含まず最大300点）と1つの `transform.calculate` を使います。式は最大512文字で、四則演算、比較、三項演算子、`min`、`max`、`pow`、`abs`、`sqrt`、`sin`、`cos` に対応しています。
- `params` に数値のスライダーを1つ指定できます。`bind` に `input: "range"`、`min`、`max`、`step` を指定してください。操作はプレビュー内だけに反映され、再描画すると初期値に戻ります。
- 外部データの読み込み、任意のスクリプト、マウスオーバーによるツールチップには対応していません。

```vega-lite
{
  "data": { "values": [
    { "月": "1月", "件数": 12 },
    { "月": "2月", "件数": 18 },
    { "月": "3月", "件数": 16 }
  ] },
  "mark": "bar",
  "encoding": {
    "x": { "field": "月", "type": "nominal" },
    "y": { "field": "件数", "type": "quantitative" }
  }
}
```
