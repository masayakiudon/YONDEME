// A4 page images preserve the preview, with an invisible Unicode text layer
// for search. All document text is hex encoded, never interpolated as PDF syntax.
export type TextRun = { text: string; x: number; y: number; size: number; width: number };
const encode = (s: string) => new TextEncoder().encode(s);
const n = (x: number) => x.toFixed(3);
function hex(text: string) {
  let s = '';
  for (let i = 0; i < text.length; i++) s += text.charCodeAt(i).toString(16).padStart(4, '0');
  return s;
}

export class A4Pdf {
  private parts: BlobPart[] = [];
  private offsets = [0];
  private length = 0;
  private pages: number[] = [];
  private push(part: string | Uint8Array<ArrayBuffer>) {
    const data = typeof part === 'string' ? encode(part) : part;
    this.parts.push(data);
    this.length += data.byteLength;
  }
  private object(id: number, body: string, stream?: Uint8Array<ArrayBuffer>) {
    this.offsets[id] = this.length;
    this.push(id + ' 0 obj\n<< ' + body);
    if (stream) {
      this.push(' /Length ' + stream.length + ' >>\nstream\n');
      this.push(stream);
      this.push('\nendstream');
    } else this.push(' >>');
    this.push('\nendobj\n');
  }
  constructor() {
    this.push('%PDF-1.7\n%âãÏÓ\n');
    this.object(1, '/Type /Catalog /Pages 2 0 R');
    this.object(3, '/Type /Font /Subtype /Type1 /BaseFont /Helvetica');
    this.object(4, '/Type /Font /Subtype /Type0 /BaseFont /HeiseiKakuGo-W5 /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 6 0 R');
    this.object(5, '/Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiKakuGo-W5 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 6 >> /DW 1000');
    this.object(6, '', encode('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /YondemeUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\nendcmap\nCMapName currentdict /CMap defineresource pop\nend end'));
  }
  add(jpeg: Uint8Array<ArrayBuffer>, width: number, height: number, runs: TextRun[]) {
    const id = 7 + this.pages.length * 3;
    const scale = 523 / width;
    this.pages.push(id);
    const h = height * scale;
    let ops = 'q 523 0 0 ' + n(h) + ' 36 ' + n(806 - h) + ' cm /I Do Q\n';
    for (const r of runs) {
      if (!r.text.trim() || !r.width || !r.size) continue;
      ops += 'BT /T ' + n(r.size * scale) + ' Tf 3 Tr ' + n(100*r.width/(r.size*r.text.length)) +
        ' Tz ' + n(36 + r.x * scale) + ' ' + n(806 - r.y * scale) + ' Td <' + hex(r.text) + '> Tj ET\n';
    }
    ops += 'BT /F 9 Tf 0 Tr 0.4 g 294 16 Td (' + this.pages.length + ') Tj ET';
    this.object(id, '/Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R /T 4 0 R >> /XObject << /I ' + (id+1) + ' 0 R >> >> /Contents ' + (id+2) + ' 0 R');
    this.object(id+1, '/Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpeg);
    this.object(id+2, '', encode(ops));
  }
  finish() {
    this.object(2, '/Type /Pages /Count ' + this.pages.length + ' /Kids [' + this.pages.map(id => id + ' 0 R').join(' ') + ']');
    const start = this.length;
    this.push('xref\n0 ' + this.offsets.length + '\n0000000000 65535 f \n');
    for (const offset of this.offsets.slice(1)) this.push(String(offset).padStart(10,'0') + ' 00000 n \n');
    this.push('trailer\n<< /Size ' + this.offsets.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
    return new Blob(this.parts, { type: 'application/pdf' });
  }
}
