export type Band = { top: number; bottom: number };
export type Slice = Band & { header?: Band };
export type Table = Band & { header: Band };

export function imageName(base: string, index: number, count: number) {
  return base + (count > 1 ? '_' + String(index + 1).padStart(3, '0') : '') + '.png';
}

// All positions are integer output pixels. Never add a gap between slices.
export function paginate(total: number, limit: number, bands: Band[], tables: Table[] = []): Slice[] {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(limit) || limit < 1 || total < 1)
    throw Error('出力サイズを確認してください。');
  const sorted = bands.slice().sort((a, b) => b.top - a.top);
  const pages: Slice[] = [];
  let top = 0;
  while (top < total) {
    const header = tables.find(t => top >= t.header.bottom && top < t.bottom &&
      t.header.bottom - t.header.top < limit / 3)?.header;
    const room = limit - (header ? header.bottom - header.top : 0);
    let bottom = Math.min(total, top + room);
    if (bottom < total) {
      for (const band of sorted) {
        if (band.top <= top) break;
        if (band.top < bottom && bottom < band.bottom && band.bottom - band.top <= room)
          bottom = band.top;
      }
    }
    pages.push({ top, bottom, header });
    if (pages.length > 300) throw Error('出力が300枚を超えます。高さを増やすか、文書を分けてください。');
    top = bottom;
  }
  return pages;
}
