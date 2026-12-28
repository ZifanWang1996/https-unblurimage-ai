// Run on Link after a preview build. Only use the local static export.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const photos = [
  ['bottles-at-a-bar.jpg',1024,701,'7b33a70bb11c6d1278cd3230397d3f82a0912ffd568e39a4c1b6093f410e5eaf'],
  ['eileen-collins.jpg',512,512,'75cec9cbdebf0093d8d14fe8df6503b3b5217df31e7e51d128a2d25b201b0eec']
];
await mkdir('.cache',{recursive:true});
const dir = await mkdtemp('.cache/photo-check-');
console.log(dir);
async function verify(path, photo, preview) {
  const [name,width,height,hash] = photo;
  const input = await readFile(`public/samples/${name}`);
  assert.equal(digest(input),hash);
  const bytes = await readFile(path);
  const {format,width:w,height:h} = await sharp(bytes).metadata();
  assert.deepEqual([format,w,h],['jpeg',width,height]);
  const pixels = data => sharp(data,{failOn:'warning'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const [original,output] = await Promise.all([pixels(input),pixels(bytes)]);
  const mae = output.reduce((sum,v,i)=>sum+Math.abs(v-original[i]),0)/output.length;
  assert(mae>0 && mae<15,`Unexpected change for ${name}: ${mae}`);
  const shown = await preview.evaluate(async img => {
    await img.decode();
    const data = await (await fetch(img.currentSrc)).arrayBuffer();
    return [img.naturalWidth,img.naturalHeight,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))];
  });
  assert.deepEqual(shown,[width,height,[...Buffer.from(digest(bytes),'hex')]]);
  console.log({path,name,width,height,format,bytes:bytes.length,mae,previewSHA256:digest(bytes)});
}
async function unpack(path, previews) {
  const bytes = await readFile(path);
  console.log(path,bytes.length,digest(bytes));
  const reader = new ZipReader(new Uint8ArrayReader(bytes),{useWebWorkers:false});
  try {
    const entries = await reader.getEntries();
    assert.equal(entries.length,photos.length);
    for(const [i,photo] of photos.entries()) {
      const name = `${i+1}-${photo[0].slice(0,-4)}-corrected.jpg`;
      const entry = entries.find(e=>e.filename===name);
      assert(entry && !entry.directory);
      const file = `${path}-${name}`;
      await writeFile(file,await entry.getData(new Uint8ArrayWriter(),{checkSignature:true}));
      await previews.nth(i).click(); await verify(file,photo,previews.page().locator("#batch img"));
    }
  } finally { await reader.close(); }
}
async function credits(tool, batch = false) {
  const credit = tool.locator('[data-shipsite-example-credit]');
  await credit.waitFor();
  const text = await credit.innerText();
  assert.match(text,/Bottles at a Bar.*by Edwin Land, CC BY 2\.0/i);
  const link = async (name,url) => assert.equal(await credit.getByRole('link',{name}).getAttribute('href'),url);
  await link(/Bottles at a bar/i,'https://www.flickr.com/photos/edwinland/127085104/');
  await link('CC BY 2.0','https://creativecommons.org/licenses/by/2.0/');
  if (batch) {
    assert.match(text,/Eileen Collins by NASA, public domain .*softened/);
    await link('Eileen Collins','https://scikit-image.org/docs/0.24.x/api/skimage.data.html#skimage.data.astronaut');
  }
  console.log(text);
}
async function check(browser,width,height) {
  const page = await browser.newPage({viewport:{width,height},isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  const prefix = `${dir}/${width}`;
  const origin = 'http://localhost:4173';
  await page.route('**/*',async route=>{
    const req = route.request();
    const {origin:host,pathname} = new URL(req.url());
    if(host!==origin || req.method()!=='GET' || pathname.startsWith('/api/')) return route.abort();
    const path = `dist${pathname}${pathname.endsWith('/')?'index.html':''}`;
    try { await route.fulfill({path}); } catch { await route.abort(); }
  });
  const feedback = page.getByRole('link',{name:/share feedback/i});
  const absent = async()=>assert.equal(await feedback.count(),0);
  const shot = name=>page.screenshot({path:`${prefix}-${name}.png`,fullPage:true});
  async function save(button,name) {
    const [download] = await Promise.all([page.waitForEvent('download'),button.click()]);
    assert.equal(download.suggestedFilename(),name);
    const path = `${prefix}-${name}`;
    await download.saveAs(path);
    return path;
  }
  await page.goto(`${origin}/pricing/`);
  for(const title of ['What happens if I cancel?','Does cancelling refund a payment?']) {
    const faq = page.locator('#faq details').filter({hasText:title});
    await faq.locator('summary').click();
    await faq.locator('p').waitFor();
    console.log(width,await faq.innerText());
  }
  await shot('pricing');
  await page.locator('a[href="/#sample-set"]').click();
  const batch = page.locator('#batch');
  await page.locator('#batch[open] #sample-set').waitFor();
  await absent();
  await credits(batch,true);
  await page.locator('#sample-set').click();
  const output = batch.locator('[data-state="success"]');
  await output.waitFor();
  await absent();
  await shot('batch');
  await unpack(await save(output.locator('button.primary'),'corrected-photos.zip'),output.locator('[data-batch-preview]'));
  await absent();
  await page.goto(`${origin}/`);
  const single = page.locator('[data-tool="correct-photo"]');
  await credits(single);
  await absent();
  await single.locator('#photo').setInputFiles(`public/samples/${photos[0][0]}`);
  await single.locator('[data-state="ready"]').waitFor();
  await absent();
  await single.locator('[data-tool-primary]').click();
  await single.locator('[data-state="success"]').waitFor();
  await feedback.waitFor();
  assert.equal(await feedback.getAttribute('href'),'/contact/');
  await shot('single');
  await verify(await save(single.locator('a.result-download'),'corrected-photo.jpg'),photos[0],single.locator('img.corrected-layer'));
  console.log(width,'Guest demo and feedback checks passed. Subscriber export pending.');
  await page.close();
}
const browser = await chromium.launch();
try {
  await check(browser,1440,900);
  await check(browser,390,844);
} finally { await browser.close(); }
