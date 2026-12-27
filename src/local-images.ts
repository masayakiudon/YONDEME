import { cleanSvg } from './clean-svg.ts';
import { readUtf8 } from './web-files.ts';

const imageExtension = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const allowedMime = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']);
export const maxLocalImageBytes = 16 * 1024 * 1024;

export function isRelativeImageReference(href: string) {
  return !!href && !href.startsWith('/') && !href.startsWith('#') && !/^[a-z][a-z\d+.-]*:/i.test(href);
}

export function localImageParts(href: string): string[] | undefined {
  if (!isRelativeImageReference(href)) return;
  try {
    const parts = href.split(/[?#]/, 1)[0].split('/').map(decodeURIComponent).filter(part => part !== '.');
    if (!parts.length || parts.length > 128 ||
      parts.some(part => !part || /[\\/:\u0000-\u001f\u007f]/u.test(part)) ||
      !imageExtension.test(parts.at(-1) ?? '')) return;
    return parts;
  } catch { return; }
}

function svgImage(bytes: Uint8Array) {
  const markup = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/.test(markup)) throw Error('SVG形式ではありません。');
  const svg = cleanSvg(markup);
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
}

export function nativeImageBlob(result: { mime: string; data: string }) {
  if (!allowedMime.has(result.mime) || typeof result.data !== 'string' ||
    result.data.length > Math.ceil(maxLocalImageBytes / 3) * 4) throw Error('対応する画像形式ではありません。');
  const binary = atob(result.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  if (result.mime === 'image/svg+xml') return svgImage(bytes);
  return new Blob([bytes], { type: result.mime });
}

// Local file and directory pickers may represent the same unchanged Markdown
// with different handles. Only compare the requested Markdown in the folder
// the reader explicitly chose. Never replace the document's existing save target.
export async function verifyBrowserImageFolder(
  root: FileSystemDirectoryHandle,
  name: string,
  original: string,
  openedHandle?: FileSystemFileHandle
) {
  const source = await root.getFileHandle(name);
  if (openedHandle && await openedHandle.isSameEntry(source).catch(() => false)) return true;
  const file = await source.getFile();
  if (file.size > 8 * 1024 * 1024) return false;
  return await readUtf8(file) === original;
}

export async function imageFromFolder(root: FileSystemDirectoryHandle, parent: string[], parts: string[]) {
  const folder = [...parent];
  for (const part of parts.slice(0, -1)) {
    if (part !== '..') folder.push(part);
    else if (folder.length) folder.pop();
    else throw Error('選択したフォルダの外にある画像は開けません。');
  }
  let directory = root;
  for (const part of folder) directory = await directory.getDirectoryHandle(part);
  const file = await (await directory.getFileHandle(parts.at(-1)!)).getFile();
  if (file.size > maxLocalImageBytes) throw Error('画像が16 MBを超えています。');
  if (/\.svg$/i.test(parts.at(-1)!)) return svgImage(new Uint8Array(await file.arrayBuffer()));
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  const mime = bytes[0] === 0x89 && ascii(1, 8) === 'PNG\r\n\u001a\n' ? 'image/png'
    : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'image/jpeg'
    : ['GIF87a','GIF89a'].includes(ascii(0, 6)) ? 'image/gif'
    : ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' ? 'image/webp' : '';
  if (!mime) throw Error('対応する画像形式ではありません。');
  return file.slice(0, file.size, mime);
}
