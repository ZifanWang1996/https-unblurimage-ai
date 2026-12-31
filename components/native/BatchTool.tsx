'use client';

import { useEffect, useRef, useState } from 'react';
import { WorkerLoadError, correctPhoto, openPhoto, photoAccept } from '@/lib/photo-correction';
import { makeBatchArchive } from '@/lib/batch-archive';
import type { batchStrings } from '@/lib/ui-strings';

const samples = ['bottles-at-a-bar.jpg', 'eileen-collins.jpg'];

type Result = { name: string; blob: Blob; url: string; width: number; height: number };

export default function BatchTool({ t }: { t: typeof batchStrings }) {
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const confirmedZip = useRef<Blob | null>(null);
  const [batchSize, setBatchSize] = useState(0);
  const [sampleResult, setSampleResult] = useState(false);
  const [selected, select] = useState(0);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'working' | 'export'>('idle');
  const [error, setError] = useState('');
  const job = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => results.forEach(result => URL.revokeObjectURL(result.url)), [results]);
  useEffect(() => () => job.current?.abort(), []);
  const ready = files.length >= 2 && files.length <= 25;

  useEffect(() => {
    function revealSample() {
      if (location.hash !== '#sample-set') return;
      const button = document.getElementById('sample-set');
      const panel = button?.closest('details');
      if (panel) panel.open = true;
      button?.scrollIntoView({block: 'center'});
    }
    revealSample();
    window.addEventListener('hashchange', revealSample);
    return () => window.removeEventListener('hashchange', revealSample);
  }, []);

  async function run(sample = false) {
    if (job.current) return;
    if (!sample && !ready) { input.current?.focus(); setError(t.choose); return; }
    const controller = new AbortController();
    job.current = controller;
    setBatchSize(sample ? samples.length : files.length);
    setPhase('working'); setError(''); setProgress(0);
    const output: Result[] = [];
    try {
      let batch = files;
      // Only fixed, bundled photos can use the free sample path.
      if (sample) {
        batch = await Promise.all(samples.map(async name => {
          const response = await fetch(`/samples/${name}`, { signal: controller.signal });
          if (!response.ok) throw new Error('Sample fetch failed');
          return new File([await response.blob()], name, { type: 'image/jpeg' });
        }));
      } else {
        const response = await fetch('/api/pay/plan', { signal: controller.signal });
        if (!response.ok) throw new Error();
        const plan = await response.json();
        if (!plan.batch_allowed) { setError(t.locked); return; }
        if (files.length > plan.batch_max || files.length > plan.remaining) { setError(t.limit); return; }
      }
      for (const [index, file] of batch.entries()) {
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
      setSampleResult(sample);
      select(0);
      confirmedZip.current = null;
      setResults(output);
    } catch (error) {
      output.forEach(result => URL.revokeObjectURL(result.url));
      if (!controller.signal.aborted) setError(error instanceof WorkerLoadError ? error.message : t.failed);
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
    let release = !sampleResult && !confirmedZip.current;
    try {
      if (release) {
        const reservation = await action('reserve');
        if (!reservation.ok) {
          release = reservation.status >= 500;
          setError(reservation.status === 401 || reservation.status === 403 ? t.locked : reservation.status === 429 ? t.limit : t.failed);
          return;
        }
      }
      controller.signal.throwIfAborted();
      const blob = confirmedZip.current ?? await makeBatchArchive(results);
      controller.signal.throwIfAborted();
      if (release && !(await action('confirm')).ok) throw new Error();
      if (!sampleResult) confirmedZip.current = blob;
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
        setFiles(Array.from(event.currentTarget.files ?? [])); setError('');
      }} />
      <button className="primary" type="button" data-tool-primary aria-disabled={!ready || phase !== 'idle'} onClick={() => void run()}>{phase === 'working' ? t.working : ready ? t.start : t.choose}</button>
      {phase === 'working' && <><progress aria-label={t.working} value={progress} max={batchSize} /><button className="pick" type="button" onClick={() => job.current?.abort()}>{t.cancel}</button></>}
    </div>
    <div>
      <button className="quiet sample-action" type="button" id="sample-set" data-shipsite-example disabled={phase !== 'idle'} onClick={() => void run(true)}>Try a sample set</button>
      <small data-shipsite-example-credit>
        <a href="https://www.flickr.com/photos/edwinland/127085104/">&ldquo;Bottles at a bar&rdquo;</a> by Edwin Land, <a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>;{' '}
        <a href="https://scikit-image.org/docs/0.24.x/api/skimage.data.html#skimage.data.astronaut">Eileen Collins</a> by NASA, public{' '}domain (softened for this example).
      </small>
    </div>
    <div data-tool-output data-state={result ? 'success' : phase === 'working' ? 'working' : error ? 'error' : 'empty'}>
      {error && !result && <p role="status">{error}</p>}
      {result && <div className="batch-result">
        <p>{sampleResult ? 'Sample ZIP · These two demo photos only. Unzip and compare each copy with its original sample at 100% zoom in the same viewer. Match the outline of a bottle neck in the bar photo and the curve of an upper eyelid in the softened portrait. For each photo, keep the sharpened copy only if that edge looks clearer without halos or added grain. Otherwise, keep that original.' : 'Last processed batch'}</p>
        <div className="batch-previews">{results.map((item, i) => <button key={item.url} className="pick" type="button" data-batch-preview aria-pressed={selected === i} onClick={() => select(i)}>{item.name}</button>)}</div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={result.url} alt={`${t.preview}: ${result.name}`} />
        <p>{result.width} × {result.height} px</p>
        <button className="primary" type="button" disabled={phase !== 'idle'} aria-busy={phase === 'export'} onClick={() => void download()}>{phase === 'export' ? t.packing : t.download}</button>
        {!sampleResult && <a href="/contact/">Share feedback on your batch (optional)</a>}
        {error && <p role="status">{error}</p>}
      </div>}
    </div>
  </details>;
}
