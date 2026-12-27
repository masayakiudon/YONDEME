import { formula } from './vega-formula.ts';
import type { TopLevelSpec } from 'vega-lite';

const MAX_SOURCE = 64 * 1024;
const MAX_ROWS = 300;
const MAX_LABEL = 120;
const MAX_DIMENSION = 1024;
const MARKS = ['bar', 'line', 'point', 'area'] as const;
const TYPES = ['quantitative', 'nominal', 'ordinal', 'temporal'] as const;
type Mark = (typeof MARKS)[number];
type DataType = (typeof TYPES)[number];
type Obj = Record<string, unknown>;
type Cell = number | string | null;
type Channel = 'x' | 'y' | 'color' | 'xOffset';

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

function label(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.length > MAX_LABEL ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    fail(`${context} must be text of up to ${MAX_LABEL} characters.`);
  }
  return value;
}

function dimension(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) ||
      value < 80 || value > MAX_DIMENSION) {
    fail(`Chart width and height must be integers from 80 to ${MAX_DIMENSION}.`);
  }
  return value;
}

function cell(value: unknown, type: DataType): Cell {
  if (value === undefined || value === null) return null;
  if (type === 'quantitative') {
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e15) {
      fail('Quantitative chart values must be numbers within ±10^15.');
    }
    return value;
  }
  if (type === 'temporal') {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      fail('Temporal chart values must be dates in YYYY-MM-DD format.');
    }
    const time = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
      fail('Invalid calendar date in chart data.');
    }
    // Use bounded UTC timestamps instead of forwarding date parsing options.
    return time;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return label(value, 'Category');
}

function bounded(value: unknown, limit: number, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) {
    fail('Unsupported ' + context);
  }
  return value;
}

function parseMark(value: unknown) {
  if (typeof value === 'string' && MARKS.includes(value as Mark)) return value as Mark;
  if (value && typeof value === 'object') {
    const def = object(value, 'mark');
    if (def.type === 'line') {
      only(def, ['type', 'point', 'strokeWidth', 'color', 'interpolate'], 'line');
      if (def.point !== undefined && typeof def.point !== 'boolean') fail('Unsupported point');
      const strokeWidth = def.strokeWidth === undefined ? 2 : bounded(def.strokeWidth, 16, 'stroke width');
      if (strokeWidth <= 0) fail('Unsupported stroke width');
      if (def.color !== undefined && (typeof def.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(def.color))) fail('Unsupported color');
      if (def.interpolate !== undefined && def.interpolate !== 'monotone' && def.interpolate !== 'linear') fail('Unsupported interpolation');
      return { type: 'line' as const, point: def.point === true, strokeWidth,
        ...(typeof def.color === 'string' ? { color: def.color } : {}),
        interpolate: def.interpolate === 'monotone' ? 'monotone' as const : 'linear' as const };
    }
    only(def, ['type', 'cornerRadiusTopLeft', 'cornerRadiusTopRight'], 'mark');
    if (def.type === 'bar') {
      const radius = (v: unknown) => {
        const n = v === undefined ? 0 : bounded(v, 64, 'corner radius');
        if (n < 0) fail('Unsupported corner radius');
        return n;
      };
      return { type: 'bar' as const, cornerRadiusTopLeft: radius(def.cornerRadiusTopLeft),
        cornerRadiusTopRight: radius(def.cornerRadiusTopRight) };
    }
  }
  fail('Supported Vega-Lite marks: bar, line, point, area.');
}

function channelOptions(key: Channel, def: Obj, type: DataType) {
  const options: {
    axis?: { title?: string | null; labelAngle?: number; grid?: boolean; gridDash?: number[]; values?: number[] };
    legend?: { orient?: 'top' | 'bottom' | 'left' | 'right'; title?: string | null };
    scale?: { domain: number[] } | { range: string[] } | { type: 'utc' };
  } = {};
  if (type === 'temporal') options.scale = { type: 'utc' };
  if (def.axis !== undefined) {
    const axis = object(def.axis, 'axis');
    only(axis, ['title', 'labelAngle', 'grid', 'gridDash', 'values'], 'axis');
    options.axis = {};
    if (axis.title !== undefined) options.axis.title = axis.title === null ? null : label(axis.title, 'Axis title');
    if (axis.grid !== undefined) {
      if (typeof axis.grid !== 'boolean') fail('Unsupported grid');
      options.axis.grid = axis.grid;
    }
    if (axis.gridDash !== undefined) {
      if (!Array.isArray(axis.gridDash) || axis.gridDash.length !== 2) fail('Unsupported grid dash');
      options.axis.gridDash = axis.gridDash.map(v => {
        if (bounded(v, 100, 'grid dash') <= 0) fail('Unsupported grid dash');
        return Number(v);
      });
    }
    if (axis.values !== undefined) {
      if (!Array.isArray(axis.values) || axis.values.length > 64) fail('Unsupported ticks');
      options.axis.values = axis.values.map(v => bounded(v, 1e12, 'tick'));
    }
    if (axis.labelAngle !== undefined) options.axis.labelAngle = bounded(axis.labelAngle, 360, 'label angle');
  }
  if (def.legend !== undefined) {
    const legend = object(def.legend, 'legend');
    only(legend, ['title', 'orient'], 'legend');
    options.legend = {};
    const side = legend.orient;
    if (side !== undefined) {
      if (side !== 'top' && side !== 'bottom' && side !== 'left' && side !== 'right') fail('Unsupported legend position');
      options.legend.orient = side;
    }
    if (legend.title !== undefined) options.legend.title = legend.title === null ? null : label(legend.title, 'Legend title');
  }
  if (def.scale !== undefined) {
    const scale = object(def.scale, 'scale');
    if (key === 'color') {
      only(scale, ['range'], 'color scale');
      if (!Array.isArray(scale.range) || !scale.range.length || scale.range.length > 64) fail('Unsupported palette');
      options.scale = { range: scale.range.map(color => {
        if (typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color)) fail('Unsupported color');
        return color;
      }) };
    } else {
      only(scale, ['domain'], 'scale');
      if (type !== 'quantitative' || !Array.isArray(scale.domain) || scale.domain.length !== 2) fail('Unsupported domain');
      const domain = scale.domain.map(n => bounded(n, 1e12, 'domain'));
      if (domain[0] >= domain[1]) fail('Unsupported domain order');
      options.scale = { domain };
    }
  }
  return options;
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

function chartTitle(value: unknown) {
  if (typeof value === 'string') return label(value, 'Title');
  const title = object(value, 'title');
  only(title, ['text', 'subtitle', 'anchor'], 'title');
  const anchor = title.anchor;
  if (anchor !== undefined && anchor !== 'start' && anchor !== 'middle' && anchor !== 'end') fail('Unsupported anchor');
  return { text: label(title.text, 'Title'), anchor: anchor as 'start' | 'middle' | 'end' | undefined,
    ...(title.subtitle === undefined ? {} : { subtitle: label(title.subtitle, 'Subtitle') }) };
}

export function parseVegaLite(source: string, override?: number, onSlider?: (slider: Slider) => void): TopLevelSpec {
  if (source.length > MAX_SOURCE) fail('Vega-Lite JSON exceeds 64 KiB.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    fail('Invalid Vega-Lite JSON.');
  }
  const spec = object(parsed, 'Vega-Lite specification');
  only(spec, ['$schema', 'description', 'title', 'width', 'height', 'data', 'mark', 'encoding', 'params', 'transform'],
    'Vega-Lite specification');
  if (spec.$schema !== undefined && (typeof spec.$schema !== 'string' ||
      !/^https:\/\/vega\.github\.io\/schema\/vega-lite\/v[56](?:\.\d+){0,2}\.json$/.test(spec.$schema))) {
    fail('Unsupported Vega-Lite schema. The schema address is never fetched.');
  }

  const mark = parseMark(spec.mark);

  const data = object(spec.data, 'data');
  if (data.sequence !== undefined) {
    data.values = sequenceRows(spec, data, override, onSlider);
  } else {
    only(data, ['values'], 'data');
    if (spec.params !== undefined || spec.transform !== undefined) fail('Unsupported inline transformation');
  }
  if (!Array.isArray(data.values) || data.values.length === 0 || data.values.length > MAX_ROWS) {
    fail(`data.values must have 1 to ${MAX_ROWS} inline rows.`);
  }

  const encoding = object(spec.encoding, 'encoding');
  only(encoding, ['x', 'y', 'color', 'xOffset', 'tooltip'], 'encoding');
  const columns = (['x', 'y', 'color', 'xOffset'] as const).flatMap((key) => {
    if ((key === 'color' || key === 'xOffset') && encoding[key] === undefined) return [];
    const def = object(encoding[key], 'encoding.' + key);
    only(def, ['field', 'type', 'title', ...(key === 'color' ? ['scale', 'legend']
      : key === 'xOffset' ? [] : ['axis', 'scale'])], 'encoding.' + key);
    const field = label(def.field, 'Field name');
    if (!field) fail('Field name must not be empty.');
    const type = key === 'xOffset' && def.type === undefined ? 'nominal' : def.type;
    if (typeof type !== 'string' || !TYPES.includes(type as DataType)) {
      fail('Supported field types: quantitative, nominal, ordinal, temporal.');
    }
    if ((key === 'color' || key === 'xOffset') && type !== 'nominal' && type !== 'ordinal') {
      fail('Groups must be nominal or ordinal.');
    }
    const title = def.title === undefined ? field : label(def.title, 'Field title');
    return [{ key, field, type: type as DataType, title, options: channelOptions(key, def, type as DataType) }];
  });

  // Never forward user properties or field expressions to the compiler. Fixed internal
  // field names also keep literal dots and brackets in the input column names harmless.
  const values = data.values.map((value) => {
    const row = object(value, 'Data row');
    const converted: Record<string, Cell> = {};
    for (const { key, field, type } of columns) {
      converted['yomu_' + key] = cell(Object.hasOwn(row, field) ? row[field] : undefined, type);
    }
    return converted;
  });

  // The preview is a static image. Accept field-only tooltip metadata without running it.
  if (encoding.tooltip !== undefined) {
    if (!Array.isArray(encoding.tooltip) || encoding.tooltip.length > 32) fail('Unsupported tooltip');
    for (const item of encoding.tooltip) {
      const tip = object(item, 'tooltip');
      only(tip, ['field'], 'tooltip');
      label(tip.field, 'Tooltip field');
    }
  }
  const fields: Partial<Record<Channel, { field: string; type: DataType; title: string }
    & ReturnType<typeof channelOptions>>> = {};
  for (const { key, type, title, options } of columns) {
    if (!values.some((row) => row['yomu_' + key] !== null)) {
      fail('Each encoded field must have at least one non-null value.');
    }
    fields[key] = {
      field: 'yomu_' + key,
      type,
      title,
      ...options
    };
  }
  return {
    data: { values },
    width: dimension(spec.width, 420),
    height: dimension(spec.height, 230),
    mark,
    encoding: fields,
    background: '#ffffff',
    ...(spec.title !== undefined ? { title: chartTitle(spec.title) } : {}),
    ...(spec.description !== undefined ? { description: label(spec.description, 'Description') } : {})
  };
}

export async function renderVegaLite(source: string, override?: number, onSlider?: (slider: Slider) => void): Promise<string> {
  const spec = parseVegaLite(source, override, onSlider);
  const [{ compile }, vega, { expressionInterpreter }] = await Promise.all([
    import('vega-lite'),
    import('vega'),
    import('vega-interpreter')
  ]);
  const blocked = async () => fail('Charts cannot access external resources.');
  const loader = Object.assign(vega.loader(), { load: blocked, sanitize: blocked });
  const runtime = vega.parse(compile(spec).spec, undefined, { ast: true });
  const view = new vega.View(runtime, { expr: expressionInterpreter, renderer: 'none', loader });
  try {
    return await view.toSVG();
  } finally {
    view.finalize();
  }
}
