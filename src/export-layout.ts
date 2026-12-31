import { paginate, type Band, type Table, type Slice } from './export-pages.ts';
import type { TextRun } from './export-pdf.ts';

export type Options = { autoWidth: boolean; pdf: boolean; visible: boolean; width: number; limit: number; natural: boolean; white: boolean };
export type Layout = { root: HTMLElement; scale: number; width: number; pages: Slice[]; runs: TextRun[]; background: string };

// Split text at visual lines, including wrapped Japanese text and preformatted code.
function measure(root: HTMLElement, scale: number, pdf: boolean) {
  const bands: Band[] = [], tables: Table[] = [], runs: TextRun[] = [];
  const origin = root.getBoundingClientRect();
  const band = (r: DOMRect) => ({
    top: Math.max(0, Math.floor((r.top-origin.top)*scale)),
    bottom: Math.ceil((r.bottom-origin.top)*scale)
  });
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const parent = text.parentElement;
    if (!parent || !text.textContent?.trim() || parent.closest('.katex-mathml,svg,style,script')) continue;
    const content = text.textContent;
    range.selectNodeContents(text);
    const rects = Array.from(range.getClientRects()).filter(r => r.width && r.height);
    for (const r of rects) bands.push(band(r));
    if (!pdf || !rects.length) continue;
    const size = parseFloat(getComputedStyle(parent).fontSize) * scale;
    let start = 0;
    for (const r of rects) {
      let lo = start + 1, hi = content.length;
      if (lo > hi) break;
      while (lo < hi) {
        const mid = Math.ceil((lo+hi)/2);
        range.setStart(text, mid-1);
        range.setEnd(text, mid);
        if (range.getBoundingClientRect().top < r.bottom - 1) lo = mid;
        else hi = mid-1;
      }
      runs.push({ text: content.slice(start,lo).replace(/[\r\n]/g,''), size, width: r.width*scale,
        x: (r.left-origin.left)*scale, y: (r.bottom-origin.top)*scale - size*0.15 });
      start = lo;
    }
  }
  root.querySelectorAll('tr,img,figure,.yomu-math-block,.katex,h1,h2,h3,h4,h5,h6').forEach(el => {
    const box = band(el.getBoundingClientRect());
    bands.push(box);
    if (/^H[1-6]$/.test(el.tagName) && el.nextElementSibling) {
      const next = el.nextElementSibling;
      const first = next.querySelector('tr,img') ?? next;
      const b = band(first.getBoundingClientRect());
      bands.push({ top: box.top, bottom: first.matches('tr,img,figure') ? b.bottom : Math.min(b.bottom, b.top + Math.ceil(26*scale)) });
    }
  });
  root.querySelectorAll('table').forEach(table => {
    if (!table.tHead) return;
    const header = band(table.tHead.getBoundingClientRect());
    const first = table.tBodies[0]?.rows[0];
    if (first) bands.push({ top:header.top, bottom:band(first.getBoundingClientRect()).bottom });
    tables.push({ ...band(table.getBoundingClientRect()), header });
  });
  return { bands, tables, runs };
}

export async function plan(view: HTMLElement, opts: Options): Promise<Layout> {
  const { pdf, visible, natural, white } = opts;
  const matchView = !pdf && opts.autoWidth;
  const zoom = parseFloat(getComputedStyle(view).zoom) || 1;
  const width = pdf ? 1569 : matchView ? Math.round(view.clientWidth * zoom) : opts.width;
  const limit = pdf ? 2310 : opts.limit;
  if (!Number.isInteger(width) || width < (matchView ? 1 : 320) || width > 4096) throw Error('幅は320〜4,096pxの整数で指定してください。');
  if (!visible && (!Number.isInteger(limit) || limit < 500 || limit > 10000)) throw Error('高さは500〜10,000pxの整数で指定してください。');
  if (!visible && width*limit > 16e6) throw Error('この幅での上限は ' + Math.floor(16e6/width) + 'px です。');
  if (!view.clientWidth) throw Error('プレビューを表示してください。');
  const root = view.cloneNode(true) as HTMLElement;
  root.classList.remove('heading-trail-enabled');
  root.classList.add('export-copy');
  if (!visible && !matchView) root.classList.add('export-whole', 'tables-fit');
  const cssWidth = visible || matchView ? view.clientWidth : pdf ? 750 : Math.max(320,Math.min(1200,width/2));
  const scale = width/cssWidth;
  const background = white ? '#ffffff' : getComputedStyle(view).getPropertyValue('--surface').trim();
  root.style.cssText = 'position:fixed;top:0;left:-20000px;zoom:1;overflow:visible;pointer-events:none;margin:0;box-sizing:border-box;width:' + cssWidth + 'px;height:auto;background:' + background;
  if (white) root.style.cssText += ';--surface:white;--page:white;--text:#202020;--muted:#505050;--line:#ddd;--sidebar:#f1f1f1;--accent-soft:#f4f4f4;color:#202020';
  root.setAttribute('aria-hidden','true');
  root.inert = true;
  root.querySelectorAll('button,.image-folder-request,.preview-notice,.yomu-chart-slider,.katex-mathml').forEach(n=>n.remove());
  if (visible || matchView) {
    const cs = getComputedStyle(view);
    root.style.padding = cs.padding;
  }
  document.body.append(root);
  try {
    await document.fonts.ready;
    await Promise.all(Array.from(root.querySelectorAll('img'), async img => {
      if (!img.getAttribute('src')) throw Error('画像を読み込んでから再度お試しください。');
      img.loading = 'eager';
      await img.decode();
    }));
    if (visible) {
      const scrollers = '.table-scroll,pre,.yomu-diagram-scroll,.yomu-math-block';
      const originals = view.querySelectorAll(scrollers);
      root.querySelectorAll(scrollers).forEach((node,i)=>{node.scrollLeft = originals[i]?.scrollLeft ?? 0;});
      const top = Math.round(view.scrollTop*scale), height = Math.round(view.clientHeight*scale);
      if (height > 10000 || width*height > 16e6) throw Error('表示範囲が大きすぎます。出力幅を小さくしてください。');
      return {root,width,scale,background,pages:[{top,bottom:top+height}],runs:[]};
    }
    const total = Math.ceil(root.getBoundingClientRect().height*scale);
    const {bands,tables,runs} = natural || pdf ? measure(root,scale,pdf) : {bands:[],tables:[],runs:[]};
    const pages = paginate(total,limit,bands,pdf ? tables : []);
    return { root,width,scale,background,pages,runs };
  } catch (e) { root.remove(); throw e; }
}
