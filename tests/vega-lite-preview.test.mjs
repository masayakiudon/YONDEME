import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVegaLite, renderVegaLite } from '../src/preview-vega-lite.ts';

const base = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: { values: [{ '売上.額': 50, 日付: '2026-12-01', 種別: '書籍' },
    { '売上.額': 80, 日付: '2026-12-13', 種別: '文具' }] },
  mark: 'bar',
  encoding: { x: { field: '日付', type: 'temporal' },
    y: { field: '売上.額', type: 'quantitative' },
    color: { field: '種別', type: 'nominal' } }
};

test('static Vega-Lite renders bounded inline data for all supported chart types', async () => {
  for (const mark of ['bar', 'line', 'point', 'area']) {
    const svg = await renderVegaLite(JSON.stringify({ ...base, mark, title: '売上集計' }));
    assert.match(svg, /^<svg\b/);
    assert.match(svg, /売上集計/);
    assert.match(svg, /売上\.額/);
    assert.match(svg, /文具/);
    assert.match(svg, /2026/);
    assert.match(svg, /role-mark/);
  }
});

test('remote data, extension points, and arbitrary Vega expressions are rejected', () => {
  for (const fragment of [
    { data: { url: 'https://example.com/data.json' } },
    { $schema: 'https://example.com/schema.json' },
    { params: [{ name: 'x', expr: '1+1' }] },
    { transform: [{ calculate: '1+1' }] },
    { config: { view: { fill: { expr: '1' } } } },
    { mark: 'image' },
    { encoding: { ...base.encoding, href: { field: 'url' } } },
    { encoding: { ...base.encoding, x: { ...base.encoding.x, axis: { labelExpr: '1+1' } } } }
  ]) assert.throws(() => parseVegaLite(JSON.stringify({ ...base, ...fragment })), /Unsupported|Supported/);
});

test('rendered text is escaped while unsafe property names are never forwarded', async () => {
  const svg = await renderVegaLite(JSON.stringify({
    ...base, title: '</text><script>alert(1)</script>',
    data: { values: [JSON.parse('{"日付":"2026-12-01","売上.額":10,"種別":"<img>","__proto__":{"polluted":1}}')] }
  }));
  assert.match(svg, /&lt;script&gt;/);
  assert.match(svg, /&lt;img&gt;/);
  assert.doesNotMatch(svg, /<script|<img|__proto__/);
  assert.equal(Object.prototype.polluted, undefined);
});

test('rejects excessive data, invalid dimensions, and malformed calendar dates', () => {
  assert.throws(() => parseVegaLite(' '.repeat(65_537)), /64 KiB/);
  assert.throws(() => parseVegaLite(JSON.stringify({ ...base, width: 9999 })), /1024/);
  assert.throws(() => parseVegaLite(JSON.stringify({
    ...base, data: { values: Array.from({ length: 301 }, () => ({ x: 1 })) }
  })), /300/);
  assert.throws(() => parseVegaLite(JSON.stringify({
    ...base, data: { values: [{ 日付: '2026-02-29' }] }
  })), /calendar date/);
});

test('grouped bars preserve domains, axis labels and palette', async () => {
  const spec = {
    ...base, mark: { type: 'bar', cornerRadiusTopLeft: 2, cornerRadiusTopRight: 2 },
    encoding: {
      x: { field: '日付', type: 'nominal', axis: { title: null, labelAngle: -28 } },
      xOffset: { field: '種別' },
      y: { ...base.encoding.y, axis: { title: '金額' }, scale: { domain: [0, 100] } },
      color: { ...base.encoding.color, scale: { range: ['#123456', '#abcdef'] }, legend: { title: null } },
      tooltip: [{ field: '日付' }, { field: '種別' }]
    }
  };
  const parsed = parseVegaLite(JSON.stringify(spec));
  assert.deepEqual(parsed.encoding.y.scale.domain, [0, 100]);
  assert.equal(parsed.encoding.xOffset.type, 'nominal');
  const svg = await renderVegaLite(JSON.stringify(spec));
  assert.match(svg, /金額/);
  assert.match(svg, /#123456/);
  assert.match(svg, /#abcdef/);
  for (const override of [
    { xOffset: { field: '種別', expr: '1' } },
    { tooltip: [{ field: '日付', signal: 'x' }] },
    { color: { ...base.encoding.color, scale: { range: ['url(https://example.org)'] } } },
    { y: { ...base.encoding.y, scale: { domain: [0, { signal: 'x' }] } } }
  ]) assert.throws(() => parseVegaLite(JSON.stringify({ ...spec, encoding: { ...spec.encoding, ...override } })));
});

test('example charts show 15 markers and update the Color Dodge curve at its boundaries', async () => {
  const { readFileSync } = await import('node:fs');
  const examples = readFileSync(new URL('../docs/vega-lite-examples.md', import.meta.url), 'utf8');
  const [lines, curve] = [...examples.matchAll(/```vega-lite\n([\s\S]+?)\n```/gi)].map(m => m[1]);
  const svg = await renderVegaLite(lines);
  assert.equal(svg.match(/aria-roledescription="point"/g)?.length, 15);
  assert.match(svg, /2048×2048/);
  assert.match(svg, /stroke-dasharray="2,4"/);
  const rows = parseVegaLite(curve).data.values;
  assert.equal(rows.length, 201);
  assert.equal(rows[0].result, 0.02);
  assert.ok(Math.abs(rows[196].result - 1) < 1e-10);
  assert.equal(rows.at(-1).result, 1);
  assert.ok(parseVegaLite(curve, 0).data.values.every(row => row.result === 0));
  assert.ok(parseVegaLite(curve, 1).data.values.every(row => row.result === 1));
  assert.match(await renderVegaLite(curve, 0.75), /result: 0.75/);
});

test('sequence calculations accept only bounded numeric operations and the declared variable', () => {
  const spec = {
    data: { sequence: { start: 0, stop: 3, as: 'x' } },
    mark: { type: 'line', point: true },
    encoding: { x: { field: 'x', type: 'quantitative' }, y: { field: 'y', type: 'quantitative' } }
  };
  const compile = (calculate, extra = {}) => parseVegaLite(JSON.stringify({
    ...spec, transform: [{ calculate, as: 'y' }], ...extra
  }));
  assert.deepEqual(compile('pow(datum.x,2)').data.values.map(row => row.y), [0, 1, 4]);
  for (const expr of ['datum.other', 'datum.x.constructor', 'window.alert(1)', 'random()', 'datum[x]', 'sqrt(1,2)']) {
    assert.throws(() => compile(expr));
  }
  for (const step of [0, -1, 0.0001]) {
    assert.throws(() => compile('datum.x', { data: { sequence: { ...spec.data.sequence, step } } }));
  }
  assert.throws(() => compile('datum.x', { mark: { type: 'line', color: 'url(https://example.org)' } }));
  assert.throws(() => compile('datum.x', { params: [{ name: 'a', value: 0, bind: { input: 'range', min: 0, max: 1, step: 0 } }] }));
});

const faceted = {
  data: { values: Array.from({ length: 390 }, (_, i) => ({
    'panel.id': 'Panel ' + Math.floor(i / 78), series: ['R', 'G', 'B'][i % 3],
    x: Math.floor((i % 78) / 3) / 25, y: (i % 78) / 78
  })) },
  facet: { field: 'panel.id', type: 'nominal', title: null },
  columns: 3,
  spec: {
    width: 170, height: 115, mark: { type: 'line', strokeWidth: 1.7 },
    encoding: {
      x: { field: 'x', type: 'quantitative', axis: { tickCount: 3 } },
      y: { field: 'y', type: 'quantitative', scale: { domain: [0, 1] } },
      color: { field: 'series', type: 'nominal', scale: {
        domain: ['R', 'G', 'B'], range: ['#c43c39', '#30834a', '#3269a8']
      } }
    }
  }
};

test('facet layouts accept standard and nested columns, retaining all panels and series', async () => {
  const { columns, facet, ...rest } = faceted;
  const standard = parseVegaLite(JSON.stringify(faceted));
  const nested = parseVegaLite(JSON.stringify({ ...rest, facet: { ...facet, columns } }));
  assert.deepEqual(nested, standard);
  assert.equal(standard.columns, 3);
  assert.equal(standard.spec.encoding.x.axis.tickCount, 3);
  assert.equal(standard.facet.field, 'panel\\.id');
  const svg = await renderVegaLite(JSON.stringify(faceted));
  assert.equal(svg.match(/aria-roledescription="line mark"/g)?.length, 15);
  for (let i = 0; i < 5; i++) assert.ok(svg.includes('Panel ' + i));
  for (const color of faceted.spec.encoding.color.scale.range) assert.ok(svg.includes(color));
});

test('facet specs reject excessive layouts, nested data and untrusted options', () => {
  const { spec, data, facet } = faceted;
  for (const fragment of [
    { columns: 0 }, { columns: 1.5 }, { columns: 13 },
    { facet: { ...facet, field: 'missing' } },
    { data: { values: Array.from({ length: 1201 }, () => data.values[0]) } },
    { data: { values: data.values.slice(0, 13).map((row, i) => ({ ...row, 'panel.id': i })) } },
    { spec: { ...spec, data: { url: 'https://example.org' } } },
    { spec: { ...spec, transform: [{ calculate: '1' }] } },
    { spec: { ...spec, encoding: { ...spec.encoding, x: { ...spec.encoding.x, axis: { tickCount: 10000 } } } } },
    { spec: { ...spec, encoding: { ...spec.encoding, color: { ...spec.encoding.color,
      scale: { range: ['#112233'], domain: [{ signal: 'x' }] } } } } }
  ]) assert.throws(() => parseVegaLite(JSON.stringify({ ...faceted, ...fragment })));
});

test('step charts retain all markers and ticks while showing every fifth label', async () => {
  const spec = {
    ...base, description: 'x'.repeat(149), width: 680, height: 380,
    data: { values: ['Mac','iPad','Android'].flatMap((platform, i) =>
      Array.from({ length: i ? 10 : 11 }, (_, j) => ({
        platform, date: '2026-12-' + (10 + j), cumulative: j * 7 + (i ? 0 : 1)
      }))) },
    mark: { type: 'line', point: { filled: true, size: 45 }, interpolate: 'step-after' },
    encoding: {
      x: { field: 'date', type: 'temporal', axis: { format: '%-m/%-d', tickCount: 8 } },
      y: { field: 'cumulative', type: 'quantitative', scale: { domain: [0, 71], nice: false, zero: true },
        axis: { values: Array.from({ length: 72 }, (_, i) => i), grid: false, tickMinStep: 1,
          labelExpr: "datum.value % 5 == 0 ? datum.label : ''" } },
      detail: { field: 'platform' }, color: { field: 'platform', type: 'nominal' },
      tooltip: [{ field: 'date', title: '日付', type: 'temporal' }]
    }
  };
  const svg = await renderVegaLite(JSON.stringify(spec));
  assert.equal(svg.match(/aria-roledescription="line mark"/g)?.length, 3);
  assert.equal(svg.match(/aria-roledescription="point"/g)?.length, 31);
  assert.match(svg, />12\/1\d<\/text>/);
  assert.match(svg, />70<\/text>/);
  assert.doesNotMatch(svg, />69<\/text>/);
  const invalid = [
    s => s.encoding.y.axis.labelExpr += ' + datum.value',
    s => s.encoding.y.axis.labelExpr = "datum.value % 0 == 0 ? datum.label : ''",
    s => s.encoding.y.axis.values = Array(257).fill(1),
    s => s.encoding.x.axis.format = '%Y' + "' + datum.value",
    s => s.mark.point.size = -1,
    s => s.mark.point.href = 'https://example.org/',
    s => s.encoding.detail.expr = '1+1',
    s => s.encoding.y.scale.nice = { signal: 'x' },
    s => s.encoding.y.axis.tickMinStep = 0,
    s => s.tooltip = [{ field: 'date', expr: '1' }]
  ];
  for (const mutate of invalid) {
    const unsafe = structuredClone(spec);
    mutate(unsafe);
    assert.throws(() => parseVegaLite(JSON.stringify(unsafe)));
  }
});

const data = { values: [
  { group: 'A', x: 1, y: 1 }, { group: 'A', x: 2, y: 4 },
  { group: 'B', x: 3, y: 5 }, { group: 'B', x: 4, y: 8 }
] };
const x = { field: 'x', type: 'quantitative' };
const y = { field: 'y', type: 'quantitative' };
const group = { field: 'group', type: 'nominal' };
const bars = { mark: 'bar', encoding: { x: group, y: { ...y, aggregate: 'mean' } } };

test('static Vega-Lite uses native arcs, heatmaps, statistics and composition', async () => {
  for (const mark of ['arc', { type: 'arc', innerRadius: 40 }]) {
    const svg = await renderVegaLite(JSON.stringify({ data, mark,
      encoding: { theta: { ...y, aggregate: 'sum' }, color: group } }));
    assert.equal(svg.match(/aria-roledescription="arc mark"/g)?.length, 2);
  }
  for (const chart of [
    { mark: 'rect', encoding: { x: group, y: { ...x, type: 'ordinal' }, color: y } },
    { mark: 'bar', encoding: { x: { ...x, bin: true }, y: { aggregate: 'count', type: 'quantitative' } } },
    { mark: 'boxplot', encoding: { x: group, y } },
    { mark: 'errorbar', encoding: { x: group, y } },
    { mark: 'circle', encoding: { x, y: { ...y, scale: { type: 'log' } }, size: y } },
    { layer: [bars, { mark: 'text', encoding: { ...bars.encoding, text: bars.encoding.y } },
      { mark: 'rule', encoding: { y: { datum: 2 } } }], resolve: { scale: { y: 'independent' } } },
    { hconcat: [bars, { mark: 'point', encoding: { x, y } }], config: { view: { stroke: null } } },
    { vconcat: [bars, { mark: 'line', encoding: { x, y } }] },
    { repeat: ['x', 'y'], spec: { mark: 'bar', encoding: { x: group, y: { ...y, field: { repeat: 'repeat' } } } } },
    { transform: [{ filter: { field: 'x', gt: 1 } }, { regression: 'y', on: 'x' }], mark: 'line', encoding: { x, y } },
    { transform: [{ window: [{ op: 'sum', field: 'y', as: 'total' }], frame: [null, 0] }],
      mark: 'line', encoding: { x, y: { ...y, field: 'total' } } },
    { transform: [{ density: 'y', as: ['x', 'y'] }], mark: 'area', encoding: { x, y } }
  ]) {
    const svg = await renderVegaLite(JSON.stringify({ data, ...chart }));
    assert.match(svg, /role-mark/, JSON.stringify(chart));
  }
});

test('nested panels cannot introduce external sources, arbitrary expressions or excessive work', () => {
  for (const extra of [
    { data: { url: 'file:///example.csv' } }, { mark: 'image' }, { on: [{ events: 'click' }] },
    { transform: [{ regression: 'y', on: [{ events: 'click' }] }] },
    { transform: [{ filter: 'true' }] }, { transform: [{ calculate: '1', as: 'x' }] },
    { transform: [{ lookup: 'group', from: { data: { url: 'https://example.org/' } } }] },
    { config: { style: { cell: { fill: { expr: '1' } } } } },
    { transform: [{ density: 'x', steps: 1000000 }] },
    { encoding: { x: { ...x, axis: { labelExpr: 'datum.value' } } } },
    { transform: [{ fold: Array(80).fill('x') }, { fold: Array(80).fill('x') }] },
    { layer: Array(25).fill(bars) }
  ]) assert.throws(() => parseVegaLite(JSON.stringify({ data, hconcat: [bars, { ...bars, ...extra }] })));
});
