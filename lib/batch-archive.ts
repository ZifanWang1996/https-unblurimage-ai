/** Build a ZIP locally. Never send photo data or filenames to the authorization API. */
export async function makeBatchArchive(photos: readonly { name: string; blob: Blob }[]): Promise<Blob> {
  const { BlobReader, BlobWriter, ZipWriter } = await import('@zip.js/zip.js');
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  for (const [index, { name, blob }] of photos.entries()) {
    const stem = name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 120).trim() || 'photo';
    const extension = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
    await zip.add(`${index + 1}-${stem}-corrected.${extension}`, new BlobReader(blob), { level: 0, useWebWorkers: false });
  }
  return zip.close();
}
