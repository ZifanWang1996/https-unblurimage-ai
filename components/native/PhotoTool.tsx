'use client';
import { WorkerLoadError } from '@/lib/photo-correction';
import { useEffect, useRef, useState } from 'react';
import { photoOperation, runPhotoOperation } from '@/lib/capabilities';
import { openPhoto, PhotoError, photoAccept, type OpenPhoto, type CorrectionStage } from '@/lib/photo-correction';
import { track } from '@/lib/site-events';
import type { UiStrings } from '@/lib/ui-strings';

export function PhotoTool({ t }: { t: UiStrings }) {
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  const job = useRef<AbortController | null>(null);
  const selection = useRef(0);
  const [photo, setPhoto] = useState<OpenPhoto>();
  const [sampleSelected, setSampleSelected] = useState(false);
  const [saved, setResult] = useState<{url:string; bytes:number; sourceUrl:string}>();
  const result = saved?.sourceUrl === photo?.url ? saved : undefined;
  const [stage, setStage] = useState<CorrectionStage>();
  const [phase, setPhase] = useState<'idle'|'reading'|'working'>('idle');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drag, setDrag] = useState(false);
  const [split, setSplit] = useState(50);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  useEffect(() => () => { if (saved) URL.revokeObjectURL(saved.url); }, [saved]);
  useEffect(() => () => { selection.current++; job.current?.abort(); }, []);

  const report = useRef<Record<string, string | number> | undefined>(undefined);
  function finishReport(next: string) {
    if (!report.current) return;
    track('tool_job', { ...report.current, next }, next === 'leave');
    report.current = undefined;
  }
  useEffect(() => {
    const leave = () => finishReport('leave');
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  async function select(file?: File | (() => Promise<File>), autoRun = false) {
    if (!file) return;
    const id = ++selection.current;
    job.current?.abort(); job.current = null;
    setPhase('reading'); setError(''); setNotice('');
    try {
      const next = await openPhoto(typeof file === 'function' ? await file() : file);
      if (id !== selection.current) { URL.revokeObjectURL(next.url); return; }
      finishReport('another');
      setPhoto(next); setSampleSelected(autoRun); setSplit(50);
      if (autoRun) await run(next);
    } catch (e) {
      if (id === selection.current) setError(t[e instanceof PhotoError ? e.code : 'decode']);
    } finally { if (id === selection.current && !job.current) setPhase('idle'); }
  }

  async function run(sample?: OpenPhoto) {
    const source = sample ?? photo;
    if (!source) { pick.current?.focus(); return; }
    if ((!sample && phase !== 'idle') || job.current) return;
    finishReport('retry');
    const started = performance.now();
    const info = { tool: 'correct-photo', lane: 'device' };
    const fmt = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[source.file.type];
    track('task_start', info);
    let outcome = 'stopped';
    const controller = new AbortController(); job.current = controller;
    setStage(undefined); setError(''); setNotice(''); setPhase('working');
    try {
      const blob = await runPhotoOperation(source, controller.signal, setStage);
      if (!controller.signal.aborted) {
        setResult({sourceUrl: source.url, url: URL.createObjectURL(blob), bytes: blob.size});
        outcome = 'ok';
        track('task_complete', info);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof WorkerLoadError ? error.message : t.process);
        outcome = 'error';
        track('task_error', { ...info, reason: 'processing_failed' });
      }
    } finally {
      report.current = { ...info, ...(fmt ? { fmt } : {}), outcome,
        ...(outcome === 'error' ? { reason: 'processing_failed' } : {}),
        ms: Math.round(performance.now() - started), megapixels: source.width * source.height / 1e6 };
      if (job.current === controller) { job.current = null; setPhase('idle'); }
    }
  }
  const dimensions = photo ? `${photo.width} × ${photo.height} px` : '';
  const pixels = stage?.stage === 'pixels' ? stage : undefined;
  const status = phase === 'reading' ? t.reading : stage?.stage === 'encode' ? t.encoding : pixels ? t.correcting : t.preparing;
  return <section className="bench" id="tool" aria-label={t.correction} data-tool="correct-photo" data-tool-id="correct-photo" data-capability={photoOperation} data-operation={photoOperation}>
    <div className="dock">
      <div className={`drop${drag ? ' drag-over' : ''}`} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={e => {if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);}} onDrop={e => {e.preventDefault(); setDrag(false); void select(e.dataTransfer.files[0]);}}>
        <button ref={pick} className={!photo ? "primary" : "pick"} type="button" onClick={() => input.current?.click()}>{photo ? t.replacePhoto : t.choosePhoto}</button>
        <input ref={input} id="photo" name="photo" data-tool-input="photo" type="file" aria-label={t.choosePhoto} accept={photoAccept} hidden onChange={e => {void select(e.currentTarget.files?.[0]); e.currentTarget.value = '';}} />
        <small>{photo ? photo.file.name : t.formats}</small>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {phase === 'idle' && result ? <a className="primary result-download" href={result.url} download="corrected-photo.jpg" onClick={() => { finishReport('download'); track('download', { tool: 'correct-photo', format: 'jpg' }); }}>{t.download}</a> :
        <button className="primary" type="button" data-tool-primary aria-disabled={!photo || phase !== 'idle'} aria-busy={phase !== 'idle'} onClick={() => void run()}>{phase !== 'idle' ? status : photo ? t.correctPhoto : t.addPhoto}</button>}
      {phase === 'working' && <div className="working">
        <progress aria-label={t.progress} max={pixels?.total ?? 1} value={stage?.stage === 'encode' ? 1 : pixels?.done} />
        <p role="status">{pixels && t.blocks.replace('{done}', String(pixels.done)).replace('{total}', String(pixels.total))}{pixels?.remaining && ` — ${t.remaining.replace('{seconds}', String(pixels.remaining))}`}</p>
        <button className="quiet" type="button" onClick={() => {job.current?.abort(); setNotice(t.cancelled);}}>{t.cancel}</button>
      </div>}
      {!photo && phase === 'idle' && <>
        <small>{t.correctionHint}</small>
        <button className="quiet sample-action" type="button" data-shipsite-example onClick={() => void select(async () => {
          const response = await fetch('/samples/bottles-at-a-bar.jpg');
          if (!response.ok) throw new Error('sample fetch failed');
          return new File([await response.blob()], 'bottles-at-a-bar.jpg', { type: 'image/jpeg' });
        }, true)}>{t.trySample}</button>
      </>}
      {saved && !result && <a href={saved.url} download="corrected-photo.jpg">Save previous JPEG</a>}
      {result && !sampleSelected && phase === 'idle' && <a href="/contact/">Share feedback on your result (optional)</a>}
      {(sampleSelected || (!photo && phase === 'idle')) && <small data-shipsite-example-credit><a href="https://www.flickr.com/photos/edwinland/127085104/">{t.sampleTitle}</a>{t.sampleAuthor} <a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>{t.sampleChanges}</small>}
      {notice && <small role="status">{notice}</small>}
      {result && <small>JPEG, {dimensions}, {result.bytes.toLocaleString()} B</small>}
    </div>
    <div className="after" data-tool-output data-state={result ? 'success' : phase === 'working' ? 'working' : photo ? 'ready' : 'empty'}>
      {photo ? <figure className="image">
        <div className="plate" style={{ '--photo-ratio': photo.width / photo.height } as React.CSSProperties}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.url} alt={t.original} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {result && <img className="corrected-layer" src={result.url} alt={t.corrected} style={{ clipPath: `inset(0 0 0 ${split}%)` }} />}
          {result && <span className="split-line" aria-hidden="true" style={{ left: `${split}%` }} />}
        </div>
        <figcaption><span>{t.original}{result ? ` / ${t.corrected}` : ''}</span><span>{dimensions}</span></figcaption>
        {result && <div className="split"><input id="compare" data-compare type="range" aria-label={t.comparison} min={0} max={100} value={split} onChange={e => setSplit(e.currentTarget.valueAsNumber)} /><output htmlFor="compare">{split}%</output></div>}
      </figure> : <SampleComparison />}
    </div>
  </section>;
}

function SampleComparison() {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [position, move] = useState(50);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    let result = '';
    async function prepare() {
      const response = await fetch('/samples/bottles-at-a-bar.jpg', {signal});
      if (!response.ok) throw new Error('Sample unavailable');
      const photo = await openPhoto(new File([await response.blob()], 'bottles.jpg', {type:'image/jpeg'}));
      try {
        const blob = await runPhotoOperation(photo, signal, () => {});
        if (!signal.aborted) setUrl(result = URL.createObjectURL(blob));
      } finally { URL.revokeObjectURL(photo.url); }
    }
    prepare().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (result) URL.revokeObjectURL(result); };
  }, []);
  return <figure className="image" data-example-comparison>
    <div className="plate" style={{'--photo-ratio':1024/701} as React.CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/samples/bottles-at-a-bar.jpg" alt="Bottles at a Bar, original" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img className="corrected-layer" src={url} alt="Bottles at a Bar, sharpened" style={{clipPath:`inset(0 0 0 ${position}%)`}} />}
      {url && <span className="split-line" aria-hidden="true" style={{left:`${position}%`}} />}
    </div>
    <figcaption><span>Original</span><span>{url ? 'Sharpened' : failed ? 'Check your connection and try the sample again.' : 'Sharpening…'}</span></figcaption>
    {url && <div className="split"><input type="range" aria-label="Compare sample" value={position} onChange={e=>move(e.currentTarget.valueAsNumber)} /><output>{position}%</output></div>}
  </figure>;
}
