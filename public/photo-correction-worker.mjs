// Local, bounded inverse of a mild defocus model. No image data leaves the device.
const BLOCK = 96;
const weights = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
const clamp = (n, max) => Math.max(0, Math.min(n, max));

// Two damped residual updates for Hx=y, where H is a separable five-tap PSF.
// Each update uses a confidence gate and clips the residual to limit ringing.
// A four-pixel halo keeps internal block boundaries out of the result.
export function correctPixels(source, width, height, progress) {
  const result = new Uint8ClampedArray(source.length);
  const total = Math.ceil(height / BLOCK) * Math.ceil(width / BLOCK);
  let done = 0;
  for (let y0 = 0; y0 < height; y0 += BLOCK) {
    for (let x0 = 0; x0 < width; x0 += BLOCK) {
      const w = Math.min(BLOCK, width - x0), h = Math.min(BLOCK, height - y0);
      const pitch = w + 8, rows = h + 8;
      const observed = new Float32Array(pitch * rows);
      const estimate = new Float32Array(observed.length);
      const horizontal = new Float32Array(observed.length);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < pitch; x++) {
          const i = (clamp(y0 + y - 4, height - 1) * width + clamp(x0 + x - 4, width - 1)) * 4;
          observed[y * pitch + x] = (0.2126 * source[i] + 0.7152 * source[i + 1] + 0.0722 * source[i + 2]) * source[i + 3] / 255;
        }
      }
      estimate.set(observed);
      for (let pass = 0; pass < 2; pass++) {
        const margin = pass * 2;
        for (let y = margin; y < rows - margin; y++) {
          for (let x = margin + 2; x < pitch - margin - 2; x++) {
            const j = y * pitch + x;
            horizontal[j] = (estimate[j - 2] + 4 * estimate[j - 1] + 6 * estimate[j] + 4 * estimate[j + 1] + estimate[j + 2]) / 16;
          }
        }
        for (let y = margin + 2; y < rows - margin - 2; y++) {
          for (let x = margin + 2; x < pitch - margin - 2; x++) {
            const j = y * pitch + x;
            let blurred = 0;
            for (let k = 0; k < 5; k++) blurred += horizontal[j + (k - 2) * pitch] * weights[k];
            const residual = observed[j] - blurred;
            const gate = Math.min(1, Math.max(0, Math.abs(residual) - 1.5) / 5);
            const update = estimate[j] - observed[j] + 0.65 * gate * residual;
            estimate[j] = observed[j] + Math.max(-16, Math.min(16, update));
          }
        }
      }
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const j = (y + 4) * pitch + x + 4;
          const i = ((y0 + y) * width + x0 + x) * 4;
          const difference = estimate[j] - observed[j];
          result[i] = source[i] + difference;
          result[i + 1] = source[i + 1] + difference;
          result[i + 2] = source[i + 2] + difference;
          result[i + 3] = source[i + 3];
        }
      }
      done++;
      if (done === 1 || done % 8 === 0 || done === total) progress(done, total);
    }
  }
  return result;
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = ({ data }) => {
    try {
      const { pixels, width, height } = data;
      const output = correctPixels(new Uint8ClampedArray(pixels), width, height, (done, total) => self.postMessage({ done, total }));
      self.postMessage({ pixels: output.buffer }, [output.buffer]);
    } catch {
      self.postMessage({ failed: true });
    }
  };
}
