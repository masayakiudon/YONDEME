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
    { config: { view: {} } },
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
