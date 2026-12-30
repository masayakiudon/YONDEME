import type { Slider } from './preview-vega-lite.ts';

// One isolated engine for consecutive diagrams. Discard it after inactivity or
// on a timeout so a pathological chart cannot block the reader or later charts.
let engine: Worker | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let queue = Promise.resolve();

function dispose() {
  engine?.terminate();
  engine = undefined;
}

export function renderVegaLite(source: string, override?: number, onSlider?: (slider: Slider) => void): Promise<string> {
  const task = queue.then(() => new Promise<string>((resolve, reject) => {
    clearTimeout(idle);
    const worker = engine ??= new Worker(new URL('./chart.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      clearTimeout(timeout);
      dispose();
      reject(Error('Chart worker failed or timed out'));
    };
    const timeout = setTimeout(stop, 5000);
    worker.onerror = stop;
    worker.onmessageerror = stop;
    worker.onmessage = ({ data }) => {
      clearTimeout(timeout);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      idle = setTimeout(dispose, 30000);
      if (data.error) return reject(Error('Unsupported chart'));
      if (data.slider) onSlider?.(data.slider);
      resolve(data.svg);
    };
    worker.postMessage({ source, override });
  }));
  queue = task.then(() => {}, () => {});
  return task;
}
