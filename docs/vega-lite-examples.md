# Vega-Liteで比較グラフと曲線を描く

## レイヤー数と合成時間

下の値は描画例のための架空の数値です。横軸は測定条件を等間隔に並べ、各点を直線で結びます。

```Vega-Lite
{
  "title": {"text":"Layer数とCompositing処理時間","subtitle":"2048×2048 · 処理時間（ms）· 小さいほど良い","anchor":"start"},
  "width": 610, "height": 330,
  "data": {"values":[
    {"layers":1,"ms":3,"method":"CPU Full"},
    {"layers":2,"ms":52,"method":"CPU Full"},
    {"layers":5,"ms":220,"method":"CPU Full"},
    {"layers":10,"ms":465,"method":"CPU Full"},
    {"layers":20,"ms":955,"method":"CPU Full"},
    {"layers":1,"ms":1,"method":"GPU Full"},
    {"layers":2,"ms":2,"method":"GPU Full"},
    {"layers":5,"ms":6,"method":"GPU Full"},
    {"layers":10,"ms":14,"method":"GPU Full"},
    {"layers":20,"ms":25,"method":"GPU Full"},
    {"layers":1,"ms":0.5,"method":"GPU Dirty"},
    {"layers":2,"ms":1,"method":"GPU Dirty"},
    {"layers":5,"ms":2,"method":"GPU Dirty"},
    {"layers":10,"ms":5,"method":"GPU Dirty"},
    {"layers":20,"ms":10,"method":"GPU Dirty"}
  ]},
  "mark":{"type":"line","point":true,"strokeWidth":2},
  "encoding":{
    "x":{"field":"layers","type":"ordinal","axis":{"title":null,"labelAngle":0}},
    "y":{"field":"ms","type":"quantitative","scale":{"domain":[0,1200]},"axis":{"title":null,"values":[0,300,600,900,1200],"gridDash":[2,4]}},
    "color":{"field":"method","type":"nominal","scale":{"range":["#5096ff","#ff8956","#65c781"]},"legend":{"title":null,"orient":"bottom"}}
  }
}
```

## Color Dodgeの演算特性

グラフ下の「背景色 Cb」を動かすと、出力が1に達する位置が変わります。初期値の0.02では、合成する色 Cs が0.98のときに出力が1になります。

```vega-lite
{
  "title":{"text":"Color Dodgeの演算特性","anchor":"start"},
  "width":580,"height":340,
  "params":[{"name":"Cb","value":0.02,"bind":{"input":"range","name":"背景色 Cb","min":0,"max":1,"step":0.01}}],
  "data":{"sequence":{"start":0,"stop":1.005,"step":0.005,"as":"Cs"}},
  "transform":[{"calculate":"Cb == 0 ? 0 : datum.Cs >= 1 ? 1 : min(1, Cb / (1 - datum.Cs))","as":"result"}],
  "mark":{"type":"line","strokeWidth":4,"color":"#07978d","interpolate":"monotone"},
  "encoding":{
    "x":{"field":"Cs","type":"quantitative","scale":{"domain":[0,1]},"axis":{"title":"合成する色 Cs","grid":false,"values":[0,0.25,0.5,0.75,1]}},
    "y":{"field":"result","type":"quantitative","scale":{"domain":[0,1]},"axis":{"title":"出力値","values":[0,0.25,0.5,0.75,1]}}
  }
}
```

## 円グラフとドーナツグラフ

内側の半径を表す `innerRadius` を 0 にすると円グラフになります。

```vega-lite
{
  "data": {"values": [
    {"platform":"Mac","count":71},
    {"platform":"iPad","count":46},
    {"platform":"Android","count":47}
  ]},
  "mark": {"type":"arc","innerRadius":55},
  "encoding": {
    "theta":{"field":"count","type":"quantitative"},
    "color":{"field":"platform","type":"nominal","title":"機種"}
  }
}
```

## 測定点と回帰直線

点で示した測定値に直線を重ねます。右の箱ひげ図は同じデータを機種ごとに集計します。

```vega-lite
{
  "data":{"values":[
    {"device":"A","n":1,"ms":8},{"device":"A","n":2,"ms":12},
    {"device":"A","n":3,"ms":13},{"device":"A","n":4,"ms":19},
    {"device":"B","n":1,"ms":5},{"device":"B","n":2,"ms":9},
    {"device":"B","n":3,"ms":11},{"device":"B","n":4,"ms":12}
  ]},
  "hconcat":[
    {
      "encoding":{
        "x":{"field":"n","type":"quantitative","title":"処理件数"},
        "y":{"field":"ms","type":"quantitative","title":"時間 (ms)"}
      },
      "layer":[
        {"mark":"circle","encoding":{"color":{"field":"device","type":"nominal","title":"機種"}}},
        {"transform":[{"regression":"ms","on":"n"}],"mark":{"type":"line","color":"#555555"}}
      ]
    },
    {
      "mark":"boxplot",
      "encoding":{
        "x":{"field":"device","type":"nominal","title":"機種"},
        "y":{"field":"ms","type":"quantitative","title":"時間 (ms)"}
      }
    }
  ]
}
```
