import { isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { stat, writeFile } from '@tauri-apps/plugin-fs';
import { imageName, type Band } from './export-pages.ts';
import { A4Pdf, type TextRun } from './export-pdf.ts';
import type { Layout } from './export-layout.ts';

const desktop = () => isTauri() && !/Android|iPad|iPhone|iPod/i.test(navigator.userAgent) &&
  !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
type Picker = {
  showDirectoryPicker?: (options:{mode:'readwrite'})=>Promise<FileSystemDirectoryHandle>;
  showSaveFilePicker?: (options:{suggestedName:string})=>Promise<FileSystemFileHandle>;
};
const picker = window as unknown as Picker;
export function canFolder() { return desktop() || (!isTauri() && !!picker.showDirectoryPicker); }

async function put(handle:FileSystemFileHandle, data:Blob) {
  const stream = await handle.createWritable();
  try { await stream.write(data); await stream.close(); }
  catch (e) { await stream.abort().catch(()=>{}); throw e; }
}

async function destination(name:string, names:string[], folder:boolean) {
  if (folder) {
    const dir = desktop() ? await open({directory:true, multiple:false, title:'PNGの保存先を選択'})
      : await picker.showDirectoryPicker!({mode:'readwrite'});
    if (!dir) return;
    const existing = new Set<string>();
    const path = (file:string) => String(dir) + '/' + file;
    for (const file of names) {
      try {
        if (typeof dir === 'string') await stat(path(file));
        else await dir.getFileHandle(file);
        existing.add(file);
      } catch (error) {
        if (typeof dir !== 'string' && !(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
      }
    }
    if (existing.size && !window.confirm(existing.size + '件の同名ファイルを上書きしますか？')) return;
    return async (file:string, data:Blob) => {
      if (typeof dir === 'string') {
        await writeFile(path(file),new Uint8Array(await data.arrayBuffer()),{createNew:!existing.has(file)});
      } else await put(await dir.getFileHandle(file,{create:true}),data);
    };
  }
  if (isTauri()) {
    const ext = name.split('.').pop()!;
    const path = await save({defaultPath:name, title:'エクスポート', filters:[{name:ext.toUpperCase(),extensions:[ext]}]});
    if (!path) return;
    if (!path.startsWith('content://') && !path.toLowerCase().endsWith('.'+ext)) throw Error('拡張子は .'+ext+' を指定してください。');
    return async (_file:string,data:Blob) => writeFile(path,new Uint8Array(await data.arrayBuffer()));
  }
  if (picker.showSaveFilePicker) {
    const file = await picker.showSaveFilePicker({suggestedName:name});
    const suffix = name.slice(name.lastIndexOf('.'));
    if (!file.name.toLowerCase().endsWith(suffix)) throw Error('拡張子は '+suffix+' を指定してください。');
    return async (_file:string,data:Blob) => put(file,data);
  }
  return async (_file:string,data:Blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = name;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
}

function encode(canvas:HTMLCanvasElement, pdf:boolean) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob ? resolve(blob) :
    reject(Error('画像を生成できません。出力サイズを小さくしてください。')),pdf?'image/jpeg':'image/png',0.95));
}

export async function exportFile(layout:Layout, base:string, pdf:boolean, zip:boolean, progress:(i:number)=>void, signal:AbortSignal) {
  const {root,width,scale,pages,runs,background} = layout;
  if (!base || /[\\/:*?"<>|\x00-\x1f]/.test(base) || /^\.+$/.test(base)) throw Error('ファイル名を確認してください。');
  const names = pages.map((_,i)=>imageName(base,i,pages.length));
  const multi = !pdf && pages.length > 1;
  const name = pdf ? base+'.pdf' : multi && zip ? base+'.zip' : names[0];
  const write = await destination(name,names,multi && !zip);
  if (!write) return false;
  const {default: capture} = await import('html2canvas-pro');
  const book = pdf ? new A4Pdf() : null;
  const files:Record<string,Uint8Array> = Object.create(null);
  let bytes = 0;
  for (let i=0;i<pages.length;i++) {
    signal.throwIfAborted();
    progress(i+1);
    const page = pages[i];
    const headerHeight = page.header ? page.header.bottom-page.header.top : 0;
    const height = page.bottom-page.top+headerHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const lines:TextRun[] = [];
    async function draw(part:Band, offset:number) {
      const ctx = canvas.getContext('2d')!;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0,offset,width,part.bottom-part.top);
      ctx.clip();
      ctx.translate(0,offset);
      try {
        await capture(root,{canvas,scale,width:width/scale,height:(part.bottom-part.top)/scale,
          x:0,y:part.top/scale,backgroundColor:background,logging:false,removeContainer:true,
          ignoreElements: el => el.id==='app' || el.tagName==='DIALOG' || el.tagName==='SCRIPT'});
      } finally { ctx.restore(); }
      if (pdf) for (const line of runs) {
        if (line.y>=part.top && line.y<part.bottom) lines.push({...line,y:line.y-part.top+offset});
      }
    }
    try {
      if (page.header) await draw(page.header,0);
      await draw(page,headerHeight);
      signal.throwIfAborted();
      const data = await encode(canvas,pdf);
      bytes += data.size;
      if ((book || multi && zip) && bytes > 128*1024*1024) throw Error('出力が128MBを超えます。文書を分けてください。');
      if (book) book.add(new Uint8Array(await data.arrayBuffer()),width,height,lines);
      else if (multi && zip) files[names[i]] = new Uint8Array(await data.arrayBuffer());
      else await write(names[i],data);
    } finally { canvas.width = canvas.height = 0; }
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  signal.throwIfAborted();
  if (book) await write(name,book.finish());
  else if (multi && zip) {
    const {zipSync} = await import('fflate');
    await write(name,new Blob([new Uint8Array(zipSync(files,{level:0}))],{type:'application/zip'}));
  }
  return true;
}
