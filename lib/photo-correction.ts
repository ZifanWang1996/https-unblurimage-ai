export const photoFormats = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const photoAccept = photoFormats.join(',');
const maxBytes = 24 * 1024 * 1024;
const maxPixels = 24_000_000;

export class PhotoError extends Error {
  constructor(readonly code: 'format' | 'size' | 'decode' | 'process') { super(code); }
}

export async function openPhoto(file: File) {
  if (file.size > maxBytes) throw new PhotoError('size');
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const tag = (offset: number, length: number) => String.fromCharCode(...bytes.slice(offset, offset + length));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = bytes[0] === 137 && tag(1, 3) === 'PNG';
  const webp = tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP';
  if (!jpeg && !png && !webp) throw new PhotoError('format');
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) throw new PhotoError('decode');
    if (width * height > maxPixels || width > 16384 || height > 16384) throw new PhotoError('size');
    return { image, url, width, height, file };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error instanceof PhotoError ? error : new PhotoError('decode');
  }
}
export type OpenPhoto = Awaited<ReturnType<typeof openPhoto>>;
export type CorrectionStage = { stage: 'pixels'; done: number; total: number; remaining?: number } | { stage: 'encode' };

export function correctPhoto(photo: OpenPhoto, signal: AbortSignal, update: (stage: CorrectionStage) => void): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const { image, width, height } = photo;
    const canvas = document.createElement('canvas');
    const abortError = () => new DOMException('Aborted', 'AbortError');
    if (signal.aborted) { reject(abortError()); return; }
    let worker: Worker | undefined;
    let frame = 0;
    let settled = false;
    function finish(value: Blob | Error) {
      if (settled) return;
      settled = true;
      worker?.terminate();
      cancelAnimationFrame(frame);
      canvas.width = canvas.height = 0;
      signal.removeEventListener('abort', abort);
      if (value instanceof Blob) resolve(value); else reject(value);
    }
    function abort() { finish(abortError()); }
    const fail = () => finish(new PhotoError('process'));
    signal.addEventListener('abort', abort, { once: true });
    // Give the browser a paint before drawing and transferring the original pixels.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        try {
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (!context) return fail();
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, width, height).data;
          try { worker = new Worker('/photo-correction-worker.mjs', { type: 'module' }); }
          catch { finish(new WorkerLoadError()); return; }
          const start = performance.now();
          worker.onerror = event => event.message ? fail() : finish(new WorkerLoadError());
          worker.onmessageerror = fail;
          worker.onmessage = ({ data }) => {
            try {
              if (data.failed) return fail();
              if (data.pixels instanceof ArrayBuffer) {
                worker?.terminate();
                update({ stage: 'encode' });
                // JPEG is the explicit default export; composite transparent pixels on white.
                context.putImageData(new ImageData(new Uint8ClampedArray(data.pixels), width, height), 0, 0);
                context.globalCompositeOperation = 'destination-over';
                context.fillStyle = '#fff';
                context.fillRect(0, 0, width, height);
                canvas.toBlob(blob => blob?.type === 'image/jpeg' ? finish(blob) : fail(), 'image/jpeg', 0.94);
                return;
              }
              const elapsed = (performance.now() - start) / 1000;
              const remaining = elapsed * (data.total - data.done) / data.done;
              update({ stage: 'pixels', done: data.done, total: data.total, remaining: elapsed >= 0.8 && data.done / data.total >= 0.08 && remaining >= 1 ? Math.ceil(remaining) : undefined });
            } catch { fail(); }
          };
          worker.postMessage({ pixels: pixels.buffer, width, height }, [pixels.buffer]);
        } catch { fail(); }
      });
    });
  });
}

export class WorkerLoadError extends Error {
  constructor() { super('The photo processing script could not load. Check your connection and try again.'); }
}
