'use client';

import { useEffect, useRef, useState } from 'react';
import { correctPhoto, openPhoto, photoAccept } from '@/lib/photo-correction';
import { makeBatchArchive } from '@/lib/batch-archive';
import type { batchStrings } from '@/lib/ui-strings';

type Result = { name: string; blob: Blob; url: string; width: number; height: number };

export default function BatchTool({ t }: { t: typeof batchStrings }) {
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [selected, select] = useState(0);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'working' | 'export'>('idle');
  const [error, setError] = useState('');
  const job = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => results.forEach(result => URL.revokeObjectURL(result.url)), [results]);
  useEffect(() => () => job.current?.abort(), []);
  const ready = files.length >= 2 && files.length <= 25;

  async function run() {
    if (job.current) return;
    if (!ready) { input.current?.focus(); setError(t.choose); return; }
    const controller = new AbortController();
    job.current = controller;
    setPhase('working'); setError(''); setResults([]); select(0); setProgress(0);
    const output: Result[] = [];
    try {
      const response = await fetch('/api/pay/plan', { signal: controller.signal });
      if (!response.ok) throw new Error();
      const plan = await response.json();
      if (!plan.batch_allowed) { setError(t.locked); return; }
      if (files.length > plan.batch_max || files.length > plan.remaining) { setError(t.limit); return; }
      for (const [index, file] of files.entries()) {
        controller.signal.throwIfAborted();
        const photo = await openPhoto(file);
        try {
          const blob = await correctPhoto(photo, controller.signal, stage => {
            if (stage.stage === 'pixels') setProgress(index + 0.95 * stage.done / stage.total);
          });
          controller.signal.throwIfAborted();
          output.push({ name: file.name, blob, url: URL.createObjectURL(blob), width: photo.width, height: photo.height });
          setProgress(index + 1);
        } finally { URL.revokeObjectURL(photo.url); }
      }
      setResults(output);
    } catch {
      output.forEach(result => URL.revokeObjectURL(result.url));
      if (!controller.signal.aborted) setError(t.failed);
    } finally { job.current = null; setPhase('idle'); }
  }

  async function download() {
    if (job.current || results.length < 2) return;
    const controller = new AbortController();
    job.current = controller;
    setPhase('export'); setError('');
    const request_id = crypto.randomUUID();
    const action = (action: 'reserve' | 'confirm' | 'release') => fetch('/api/batch/export', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, request_id, count: results.length }),
    });
    let release = true;
    try {
      const reservation = await action('reserve');
      if (!reservation.ok) {
        release = reservation.status >= 500;
        setError(reservation.status === 401 || reservation.status === 403 ? t.locked : reservation.status === 429 ? t.limit : t.failed);
        return;
      }
      controller.signal.throwIfAborted();
      const blob = await makeBatchArchive(results);
      controller.signal.throwIfAborted();
      if (!(await action('confirm')).ok) throw new Error();
      release = false;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = 'corrected-photos.zip';
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch { if (!controller.signal.aborted) setError(t.failed); }
    finally {
      if (release) await action('release').catch(() => {});
      job.current = null; setPhase('idle');
    }
  }

  const result = results[selected];
  return <details className="batch-tool" id="batch" data-tool="correct-batch" data-tool-id="correct-batch" data-capability="correct-batch" data-operation="correct-batch">
    <summary>{t.title}</summary>
    <div className="batch-controls">
      <label htmlFor="batch-photos">{t.choose}</label>
      <input ref={input} id="batch-photos" type="file" name="photos" data-tool-input="photos" multiple accept={photoAccept} disabled={phase !== 'idle'} onChange={event => {
        setFiles(Array.from(event.currentTarget.files ?? [])); setResults([]); select(0); setError('');
      }} />
      <button className="primary" type="button" data-tool-primary aria-disabled={!ready || phase !== 'idle'} onClick={() => void run()}>{phase === 'working' ? t.working : ready ? t.start : t.choose}</button>
      {phase === 'working' && <><progress aria-label={t.working} value={progress} max={files.length} /><button className="pick" type="button" onClick={() => job.current?.abort()}>{t.cancel}</button></>}
      {error && !result && <p role="status">{error}</p>}
    </div>
    <div data-tool-output data-state={result ? 'success' : phase === 'working' ? 'working' : 'empty'}>
      {result && <div className="batch-result">
        <div className="batch-previews">{results.map((item, i) => <button key={item.url} className="pick" type="button" data-batch-preview aria-pressed={selected === i} onClick={() => select(i)}>{item.name}</button>)}</div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={result.url} alt={`${t.preview}: ${result.name}`} />
        <p>{result.width} × {result.height} px</p>
        <button className="primary" type="button" disabled={phase !== 'idle'} aria-busy={phase === 'export'} onClick={() => void download()}>{phase === 'export' ? t.packing : t.download}</button>
        {error && <p role="status">{error}</p>}
      </div>}
    </div>
  </details>;
}
