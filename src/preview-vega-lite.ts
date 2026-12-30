import { formula } from './vega-formula.ts';
import { compile, type TopLevelSpec } from 'vega-lite';
import * as vega from 'vega';
import { expressionInterpreter } from 'vega-interpreter';

const MAX_SOURCE = 64 * 1024;
const MAX_ROWS = 300;
const MAX_FACET_ROWS = 1200;
const MAX_PANELS = 12;
const MAX_LABEL = 120;
const MAX_DIMENSION = 1024;
type Obj = Record<string, unknown>;

function fail(message: string): never {
  throw new Error(message);
}

function object(value: unknown, context: string): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${context} must be a JSON object.`);
  }
  return value as Obj;
}

function only(object: Obj, allowed: readonly string[], context: string) {
  if (Object.keys(object).some((key) => !allowed.includes(key))) {
    fail(`Unsupported property in ${context}. Supported: ${allowed.join(', ')}.`);
  }
}

function label(value: unknown, context: string, limit = MAX_LABEL): string {
  if (typeof value !== 'string' || value.length > limit ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    fail(`${context} must be text of up to ${limit} characters.`);
  }
  return value;
}

function bounded(value: unknown, limit: number, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) {
    fail('Unsupported ' + context);
  }
  return value;
}

export type Slider = { name: string; caption: string; min: number; max: number; step: number; value: number };

function sequenceRows(spec: Obj, data: Obj, override?: number, onSlider?: (slider: Slider) => void) {
  only(data, ['sequence'], 'data');
  const seq = object(data.sequence, 'sequence');
  only(seq, ['start', 'stop', 'step', 'as'], 'sequence');
  const start = bounded(seq.start, 1e9, 'start'), stop = bounded(seq.stop, 1e9, 'stop');
  const step = seq.step === undefined ? 1 : bounded(seq.step, 1e9, 'step');
  const count = Math.ceil((stop - start) / step);
  if (!(step > 0 && count > 0 && count <= MAX_ROWS)) fail('Unsupported sequence size');
  const field = seq.as === undefined ? 'data' : label(seq.as, 'Sequence field');
  if (!Array.isArray(spec.transform) || spec.transform.length !== 1) fail('Expected one calculate transform');
  const t = object(spec.transform[0], 'transform');
  only(t, ['calculate', 'as'], 'transform');
  const output = label(t.as, 'Output field');
  if (field === output || typeof t.calculate !== 'string') fail('Unsupported formula');
  let slider: Slider | undefined;
  if (spec.params !== undefined) {
    if (!Array.isArray(spec.params) || spec.params.length !== 1) fail('Unsupported parameters');
    const p = object(spec.params[0], 'parameter');
    only(p, ['name', 'value', 'bind'], 'parameter');
    const name = label(p.name, 'Parameter');
    const bind = object(p.bind, 'bind');
    only(bind, ['input', 'name', 'min', 'max', 'step'], 'bind');
    const min = bounded(bind.min, 1e9, 'minimum'), max = bounded(bind.max, 1e9, 'maximum');
    const step = bounded(bind.step, 1e9, 'slider step');
    const value = bounded(override ?? p.value, 1e9, 'slider value');
    if (!/^[a-zA-Z_]\w*$/.test(name) || bind.input !== 'range' || min >= max || step <= 0 ||
        step > max - min || value < min || value > max) fail('Unsupported slider');
    slider = { name, caption: bind.name === undefined ? name : label(bind.name, 'Slider label'), min, max, step, value };
  }
  const calculate = formula(t.calculate, field, slider);
  if (slider) onSlider?.(slider);
  return Array.from({ length: count }, (_, i) => {
    const x = start + step * i, y = calculate(x);
    return { [field]: x, [output]: Number.isFinite(y) ? y : null };
  });
}

const blockedKeys = new Set([
  'url', 'href', 'image', 'expr', 'signal', 'signals', 'params', 'selection', 'bind',
  'calculate', 'test', 'datasets', 'lookup', 'sequence', 'graticule', 'sphere',
  'cross', 'flatten', 'impute', 'sample', 'pivot', 'timeUnitBandPositionExpr',
  'usermeta', 'on', 'events', 'formatType'
]);
const transforms = new Set([
  'aggregate', 'joinaggregate', 'bin', 'timeUnit', 'filter', 'window', 'stack',
  'density', 'regression', 'loess', 'quantile', 'fold'
]);
const marks = new Set([
  'arc', 'area', 'bar', 'boxplot', 'circle', 'errorband', 'errorbar', 'line',
  'point', 'rect', 'rule', 'square', 'text', 'tick', 'trail'
]);
const dangerous = /(?:^|[.\[\]'"\\])(?:__proto__|prototype|constructor)(?:$|[.\[\]'"\\])/;
const colorURL = /url\s*\(/i;

function normalizeRows(data: Obj, limit: number): Obj[] {
  only(data, ['values'], 'data');
  if (!Array.isArray(data.values) || !data.values.length || data.values.length > limit)
    fail('Expected 1 to ' + limit + ' inline rows');
  return data.values.map(value => {
    const row = object(value, 'row');
    for (const [key, v] of Object.entries(row)) {
      if (dangerous.test(key)) { delete row[key]; continue; }
      if (typeof v === 'number') bounded(v, 1e15, 'number');
      else if (typeof v === 'string') {
        label(v, 'Cell', 4096);
        if (colorURL.test(v)) fail('Unsupported URL paint');
      } else if (v !== null && typeof v !== 'boolean') fail('Unsupported nested data');
    }
    return row;
  });
}

function positive(n: unknown, max: number, name: string) {
  if (bounded(n, max, name) <= 0) fail('Unsupported ' + name);
}

// Check the complete input tree before passing it to the official compiler.
// Keep presentation properties and composition intact, never copy runtime hooks.
function validate(spec: Obj) {
  let nodes = 0, units = 0, rows = 0, expansion = 1, panels = 1;
  const layout = ['layer', 'hconcat', 'vconcat', 'concat'];
  if (!['mark', 'facet', 'repeat', ...layout].some(k => Object.hasOwn(spec, k)))
    fail('Unsupported Vega-Lite layout');
  function visit(value: unknown, depth: number, inherited: Obj[], key = ''): void {
    if (++nodes > 12000 || depth > 24) fail('Chart too complex');
    if (typeof value === 'string') {
      if (colorURL.test(value) || dangerous.test(value)) fail('Unsupported chart string');
      return;
    }
    if (typeof value === 'number') { bounded(value, 1e15, 'number'); return; }
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      if (value.length > 256) fail('Unsupported array length');
      for (const v of value) visit(v, depth + 1, inherited, key);
      return;
    }
    const o = value as Obj;
    let data = inherited;
    if (o.data !== undefined) {
      data = normalizeRows(object(o.data, 'data'), o.facet ? MAX_FACET_ROWS : MAX_ROWS);
      rows += data.length;
      if (rows > MAX_FACET_ROWS) fail('Too many rows');
    }
    if (o.mark !== undefined) {
      const mark = typeof o.mark === 'string' ? o.mark : object(o.mark, 'mark').type;
      if (typeof mark !== 'string' || !marks.has(mark) || !data.length || ++units > 24)
        fail('Unsupported mark or missing data');
    }
    if (o.facet !== undefined) {
      const f = object(o.facet, 'facet');
      if (f.columns !== undefined) {
        o.columns ??= f.columns;
        delete f.columns;
      }
      const group = f.field ? [f] : [f.row, f.column].filter(Boolean).map(v => object(v, 'facet'));
      if (!group.length) fail('Unsupported facet');
      for (const g of group) {
        const field = label(g.field, 'Facet field');
        if (!data.some(row => Object.hasOwn(row, field))) fail('Missing facet value');
        panels *= new Set(data.map(row => row[field])).size;
      }
    }
    if (key === 'encoding') {
      if (o.xOffset && typeof o.xOffset === 'object') {
        const offset = object(o.xOffset, 'xOffset');
        if (offset.field) offset.type ??= 'nominal';
      }
      for (const channel of ['row', 'column']) {
        if (!o[channel]) continue;
        const field = label(object(o[channel], channel).field, 'Facet field');
        panels *= new Set(data.map(row => row[field])).size;
      }
    }
    if (typeof o.field === 'string') {
      const field = o.field;
      // Preserve literal dotted column names from older reports.
      if (/[.\[\]]/.test(field) && data.some(row => Object.hasOwn(row, field))) {
        o.field = field.replace(/[.\[\]]/g, '\\$&');
        o.title ??= field;
      }
      if (o.type === 'temporal') {
        if (key === 'x' || key === 'y') {
          if (o.scale === undefined) o.scale = { type: 'utc' };
        }
        for (const row of data) {
          const v = row[field];
          if (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)) {
            const ms = Date.parse(v + 'T00:00:00Z');
            if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== v)
              fail('Invalid calendar date in chart data.');
          }
        }
      }
    }
    for (const [k, v] of Object.entries(o)) {
      if (k === 'data') continue;
      // A regression's independent variable is a literal inline column.
      // Never accept event handlers or expressions in this slot.
      if (k === 'on' && key === 'transform' && typeof v === 'string' &&
          /^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/.test(v) && !dangerous.test(v) &&
          typeof o.regression === 'string' && data.some(row =>
            Object.hasOwn(row, v) && Object.hasOwn(row, String(o.regression)))) {
        only(o, ['regression', 'on', 'groupby', 'as', 'method', 'order', 'extent'], 'regression');
        if (o.order !== undefined) positive(o.order, 5, 'regression order');
        continue;
      }
      if (blockedKeys.has(k) || dangerous.test(k) || /Expr$/.test(k) && k !== 'labelExpr')
        fail('Unsupported chart property ' + k);
      if (k === 'labelExpr') {
        const m = /^\s*datum\.value\s*%\s*([1-9]\d{0,5})\s*===?\s*0\s*\?\s*datum\.label\s*:\s*(?:''|"")\s*$/.exec(label(v, 'Tick label'));
        if (!m) fail('Unsupported tick label expression');
        o[k] = "datum.value % " + Number(m[1]) + " == 0 ? datum.label : ''";
      }
      if (k === 'format' && typeof v === 'string' && (!/^[%\w\s.,+_:/年月日~^<>=$()#-]{1,40}$/u.test(v) || /\d{4}/.test(v)))
        fail('Unsupported format');
      if ((k === 'width' || k === 'height') && v !== 'container') {
        if (typeof v === 'object') positive(object(v, k).step, 128, k);
        else if (bounded(v, MAX_DIMENSION, k + ' (maximum 1024)') < 1) fail('Invalid dimension');
      }
      if (k === 'description') label(v, 'Description', 2048);
      if (k === 'columns') {
        positive(v, MAX_PANELS, k);
        if (!Number.isInteger(v)) fail('Invalid columns');
      }
      if (k === 'tickCount' || k === 'maxbins') positive(v, 256, k);
      if (k === 'tickMinStep') positive(v, 1e12, k);
      if (k === 'size' && typeof v === 'number') positive(v, 4096, k);
      if (k === 'steps' || k === 'maxsteps' || k === 'minsteps') positive(v, 256, k);
      if (k === 'step' && (key === 'quantile' || 'quantile' in o) && bounded(v, 1, k) < 0.005)
        fail('Unsupported quantile step');
      if (k === 'repeat' && typeof v !== 'string') {
        const lists = Array.isArray(v) ? [v] : Object.values(object(v, k));
        for (const list of lists) {
          if (!Array.isArray(list) || !list.length || !list.every(f => typeof f === 'string')) fail('Unsupported repeat');
          panels *= list.length;
        }
      }
      if (layout.includes(k) && Array.isArray(v) && v.length > 16) fail('Too many charts');
      if (k === 'transform') {
        if (!Array.isArray(v) || v.length > 12) fail('Unsupported transforms');
        for (const t of v) {
          const op = object(t, 'transform');
          if (Object.keys(op).filter(p => transforms.has(p)).length !== 1) fail('Unsupported transform');
          if ('fold' in op) {
            if (!Array.isArray(op.fold) || !op.fold.length) fail('Invalid fold');
            expansion *= op.fold.length;
          }
          if ('density' in op || 'quantile' in op || 'regression' in op) {
            if (op.groupby !== undefined && !Array.isArray(op.groupby)) fail('Invalid groups');
            const keys = (op.groupby ?? []) as string[];
            const groups = new Set(data.map(row => JSON.stringify(keys.map(f => row[f])))).size;
            if (groups > 12 || expansion > 1) fail('Excessive statistical groups');
            expansion *= 2;
          }
        }
      }
      if (k === 'filter') {
        const predicate = object(v, 'filter');
        only(predicate, ['field', 'equal', 'lt', 'lte', 'gt', 'gte', 'range', 'oneOf', 'valid', 'timeUnit'], 'filter');
        label(predicate.field, 'Filter field');
      }
      if (k === 'condition' && typeof v === 'string') fail('Unsupported condition');
      visit(v, depth + 1, data, k);
    }
  }
  visit(spec, 0, []);
  if (!units || panels > MAX_PANELS || panels * units > 64 || rows * units * expansion > 12000)
    fail('Unsupported chart size or layout');
}

export function parseVegaLite(source: string, override?: number, onSlider?: (slider: Slider) => void): TopLevelSpec {
  if (source.length > MAX_SOURCE) fail('Vega-Lite JSON exceeds 64 KiB.');
  const spec = object(JSON.parse(source), 'Vega-Lite specification');
  if (spec.$schema !== undefined && (typeof spec.$schema !== 'string' ||
      !/^https:\/\/vega\.github\.io\/schema\/vega-lite\/v[56](?:\.\d+){0,2}\.json$/.test(spec.$schema)))
    fail('Unsupported Vega-Lite schema');
  if (spec.data && object(spec.data, 'data').sequence !== undefined) {
    const values = sequenceRows(spec, spec.data as Obj, override, onSlider);
    spec.data = { values };
    delete spec.params;
    delete spec.transform;
  }
  validate(spec);
  delete spec.tooltip;
  return spec as unknown as TopLevelSpec;
}
export async function renderVegaLite(source: string, override?: number, onSlider?: (slider: Slider) => void): Promise<string> {
  const spec = parseVegaLite(source, override, onSlider);
  const blocked = async () => fail('Charts cannot access external resources.');
  const loader = Object.assign(vega.loader(), { load: blocked, sanitize: blocked });
  const compiled = compile(spec).spec;
  const runtime = vega.parse(compiled, undefined, { ast: true });
  const view = new vega.View(runtime, { expr: expressionInterpreter, renderer: 'none', loader });
  try {
    const svg = await view.toSVG();
    const size = /<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(svg);
    if (!size || Number(size[1]) > 8192 || Number(size[2]) > 8192 ||
        Number(size[1]) * Number(size[2]) > 16_000_000 || svg.length > 1_500_000 ||
        /<(?:image|script|foreignObject|a)\b|(?:xlink:)?href\s*=/i.test(svg)) fail('Unsupported SVG output');
    return svg;
  } finally {
    view.finalize();
  }
}
