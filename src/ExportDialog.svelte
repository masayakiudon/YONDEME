<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { plan, type Layout, type Options } from './export-layout';
  import { exportFile, canFolder } from './export-file';
  export let view: HTMLElement;
  export let filename: string;
  export let done: (ok:boolean)=>void;
  let base = filename.replace(/\.[^.]+$/,'');
  const key = 'yondeme-export-v1';
  let prefs:Partial<Options & {zip:boolean}> = {};
  try { prefs = JSON.parse(localStorage.getItem(key) || '{}') ?? {}; } catch {}
  let pdf = !!prefs.pdf;
  let autoWidth = prefs.autoWidth !== false;
  let width = prefs.width ?? 1600;
  let limit = prefs.limit ?? 3000;
  let natural = prefs.natural !== false;
  let viewport = !!prefs.visible;
  let light = !!prefs.white;
  let zip = !canFolder() || !!prefs.zip;
  let dialog:HTMLDialogElement;
  let layout: Layout | undefined;
  let error = '', status = '', busy = false;
  let serial = 0, timer:ReturnType<typeof setTimeout>;
  let job:AbortController;
  onMount(()=>{
    dialog.showModal();
    const observer = new ResizeObserver(()=> {
      if (!busy && !pdf && (autoWidth || viewport))
        schedule({pdf,autoWidth,width,limit,natural,visible:viewport,white:light});
    });
    observer.observe(view);
    return ()=>observer.disconnect();
  });
  onDestroy(()=>{ serial++; clearTimeout(timer); layout?.root.remove(); job?.abort(); });
  function schedule(options:Options) {
    const current = ++serial;
    clearTimeout(timer);
    layout?.root.remove();
    layout = undefined;
    error = '';
    timer = setTimeout(async()=>{
      try {
        const next = await plan(view,options);
        if (serial !== current) next.root.remove();
        else layout = next;
      } catch(e) { if (serial === current) error = e instanceof Error ? e.message : '出力の準備に失敗しました。'; }
    },180);
  }
  $: schedule({ pdf, autoWidth, width, limit, natural, visible:!pdf && viewport, white:pdf || light });
  function cancel() { if (busy) job.abort(); else done(false); }
  async function submit() {
    if (busy || !layout) return;
    busy = true; status = '保存先を確認中…'; error = '';
    job = new AbortController();
    const count = layout.pages.length;
    try {
      const ok = await exportFile(layout,base.trim(),pdf,zip,i=>status = '生成中　'+i+' / '+count,job.signal);
      if (ok) {
        try {localStorage.setItem(key,JSON.stringify({pdf,autoWidth,width,limit,natural,visible:viewport,white:light,zip}));} catch {}
        done(true);
      }
    } catch(e) {
      if (job.signal.aborted) error = '中止しました。保存済みの画像は残ります。';
      else if (!(e instanceof DOMException && e.name==='AbortError')) error = e instanceof Error ? e.message : '保存に失敗しました。保存先を確認してください。';
    } finally { busy = false; status = ''; }
  }
</script>
<dialog class="document-dialog export-dialog" bind:this={dialog} aria-label="エクスポート" oncancel={e=>{e.preventDefault();cancel();}}>
  <h2>エクスポート</h2>
  <form onsubmit={e=>{e.preventDefault();void submit();}}>
    <fieldset disabled={busy}>
      <label>形式<select bind:value={pdf}><option value={false}>PNG画像</option><option value={true}>PDF文書 · A4縦</option></select></label>
      <label>ファイル名<input required maxlength="120" bind:value={base}/></label>
      {#if !pdf}
        <label>出力範囲<select bind:value={viewport}><option value={false}>文書全体</option><option value={true}>現在の表示範囲</option></select></label>
        <label class="check"><input type="checkbox" bind:checked={autoWidth}/>現在の表示幅に合わせる</label>
        {#if !autoWidth}<label>出力幅（px）<input type="number" min="320" max="4096" required bind:value={width}/></label>{/if}
        {#if !viewport}
          <label>分割高さ（px）<input type="number" min="500" max="10000" required bind:value={limit}/></label>
          <label class="check"><input type="checkbox" bind:checked={natural}/>文字・図表の途中での分割を避ける</label>
        {/if}
        <label>配色<select bind:value={light}><option value={false}>現在のテーマ</option><option value={true}>白背景</option></select></label>
        {#if layout && layout.pages.length>1 && canFolder()}
          <label>保存方法<select bind:value={zip}><option value={false}>フォルダに連番で保存</option><option value={true}>ZIPにまとめる</option></select></label>
        {/if}
      {/if}
    </fieldset>
    <div class="summary" role="status">
      {#if busy}{status}
      {:else if error}{error}
      {:else if layout}
        {#if pdf}A4縦 · 全{layout.pages.length}ページ · 白背景
        {:else}{layout.width} × {Math.max(...layout.pages.map(p=>p.bottom-p.top))} px（最大） · 全{layout.pages.length}枚
          <br/>{base}{layout.pages.length>1 ? (zip ? '.zip（連番PNG）' : '_001.png …') : '.png'}
        {/if}
      {:else}出力サイズを計算中…{/if}
    </div>
    <div class="dialog-actions">
      <button type="button" onclick={cancel}>{busy ? '中止' : 'キャンセル'}</button>
      <button type="submit" disabled={busy || !layout || !base.trim()}>保存</button>
    </div>
  </form>
</dialog>
<style>
  dialog { width:410px; max-height:90dvh; overflow:auto; }
  fieldset { border:0; padding:0; margin:18px 0; min-width:0; display:grid; gap:12px; }
  label { display:grid; grid-template-columns:8em 1fr; align-items:center; font-size:14px; }
  label.check { display:flex; gap:8px; }
  .export-dialog input { min-width:0; margin:0; }
  .export-dialog input[type=checkbox] { width:auto; accent-color:var(--accent); }
  select { width:100%; min-width:0; padding:8px; border:1px solid var(--line); border-radius:7px; background:var(--surface); color:inherit; font:inherit; }
  .summary { font-size:14px; background:var(--accent-soft); padding:11px; line-height:1.6; border-radius:8px; overflow-wrap:anywhere; }
  button[type=submit] { background:var(--accent-strong); color:white; padding-inline:22px; }
  button:disabled { opacity:.5; }
</style>
