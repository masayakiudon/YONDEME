import { renderVegaLite, type Slider } from './preview-vega-lite.ts';

self.onmessage = async ({ data }) => {
  try {
    let slider: Slider | undefined;
    const svg = await renderVegaLite(data.source, data.override, value => { slider = value; });
    self.postMessage({ svg, slider });
  } catch {
    self.postMessage({ error: true });
  }
};
