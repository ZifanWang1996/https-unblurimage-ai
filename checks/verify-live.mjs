import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {chromium, webkit} from 'playwright';

const origin = new URL(process.env.SHIPSITE_URL).origin;
const engine = process.env.SHIPSITE_BROWSER;
const browser = await (engine === 'webkit' ? webkit : chromium).launch();
const report = {controls: [], downloads: [], overflow: [], consoleErrors: [], failedRequests: [], realInput: []};
const manifestValue = process.env.SHIPSITE_FIXTURES;
try {
  const manifest = manifestValue && JSON.parse(manifestValue.trim().startsWith('{') ? manifestValue : await readFile(manifestValue, 'utf8'));
  const fixtureId = manifest?.assignments.find(a => a.tool === 'correct-photo' && a.input === 'photo')?.fixture;
  const fixture = fixtureId && manifest.fixtures[fixtureId];
  assert(engine !== 'chromium' || fixture, 'Full-size photo fixture is required in Chromium');
  const file = fixture ? path.resolve(manifest.dir, fixture.file) : path.resolve('public/images/focus-edge.jpg');
  const {width, height} = await sharp(file).metadata();
  for (const mobile of engine === 'webkit' ? [false] : [false, true]) {
    const page = await browser.newPage({viewport: mobile ? {width:390,height:844} : {width:1440,height:900}, isMobile:mobile, hasTouch:mobile});
    if (mobile) await page.addInitScript(() => { delete Navigator.prototype.gpu; });
    page.on('console', m => { if (m.type() === 'error' && !/report.only/i.test(m.text())) report.consoleErrors.push(m.text()); });
    page.on('requestfailed', r => { if (r.url().startsWith(`${origin}/`)) report.failedRequests.push(`${r.method()} ${r.url()}: ${r.failure()?.errorText}`); });
    page.on('response', r => { if (r.url().startsWith(`${origin}/`) && r.status() >= 400) report.failedRequests.push(`${r.status()} ${r.url()}`); });
    try {
      await page.goto(origin);
      const tool = page.locator('[data-tool="correct-photo"]');
      const photo = tool.locator('#photo');
      const primary = tool.locator('[data-tool-primary]');
      assert.equal(await primary.getAttribute('aria-disabled'), 'true');
      const chooserPromise = page.waitForEvent('filechooser');
      await tool.locator('.drop .pick').click();
      const began = Date.now();
      await (await chooserPromise).setFiles(file);
      await tool.locator('[data-tool-output][data-state="ready"]').waitFor();
      assert.equal(await primary.getAttribute('aria-disabled'), 'false');
      await primary.click();
      const result = tool.locator('[data-tool-output][data-state="success"]');
      await result.waitFor({timeout:480000});
      assert.match(await result.innerText(), new RegExp(`${width} × ${height} px`));
      const compare = tool.locator('[data-compare]');
      await compare.press('Home');
      assert.equal(await compare.inputValue(), '0');
      await compare.press('End');
      assert.equal(await compare.inputValue(), '100');
      const box = await compare.boundingBox();
      await compare.click({position:{x:box.width / 2,y:box.height / 2}});
      assert(Number(await compare.inputValue()) > 0 && Number(await compare.inputValue()) < 100);
      const link = tool.locator('a[download="corrected-photo.jpg"]');
      if (!mobile) for (const control of [tool.locator('.drop .pick'), result, compare, link]) {
        const rect = await control.boundingBox();
        assert(rect && rect.y >= 0 && rect.y + rect.height <= 900, 'Desktop tool loop extends below the viewport');
      }
      const [download] = await Promise.all([page.waitForEvent('download'),link.click()]);
      const bytes = await readFile(await download.path());
      assert.equal(bytes.subarray(0,3).toString('hex'), 'ffd8ff');
      const output = await sharp(bytes).metadata();
      assert.deepEqual([output.width,output.height], [width,height]);
      const stats = await sharp(bytes).stats();
      assert(stats.channels.some(c => c.stdev > 0), 'JPEG is blank');
      const detail = `${width} × ${height} JPEG, ${bytes.length} B`;
      report.downloads.push({name:mobile?'phone JPEG':'desktop JPEG',ok:true,type:'JPEG',bytes:bytes.length});
      if (engine === 'chromium' && !mobile) report.realInput.push({tool:'correct-photo',fixtures:[fixtureId],ok:true,finished:true,seconds:(Date.now()-began)/1000,detail});
      await photo.setInputFiles({name:'broken.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not an image')});
      await tool.locator('.drop [role="alert"]').waitFor();
      assert.equal(await link.count(),1,'Invalid replacement should preserve the result');
      await photo.setInputFiles(file);
      await tool.locator('[data-tool-output][data-state="ready"]').waitFor();
      assert.equal(await tool.locator('.drop [role="alert"]').count(),0);
      report.controls.push({name:mobile?'phone photo correction':'desktop photo correction',ok:true,detail:'File picker, correction, keyboard and pointer comparison, download and replacement'});
      const sample = tool.locator('[data-shipsite-example]');
      const credit = tool.locator('[data-shipsite-example-credit]');
      await sample.click();
      await result.waitFor({timeout:480000});
      await credit.waitFor({state:'visible'});
      assert.match(await credit.innerText(), /“Bottles at a Bar”.*Edwin Land.*CC BY 2\.0/s);
      const [sampleDownload] = await Promise.all([page.waitForEvent('download'), link.click()]);
      const sampleBytes = await readFile(await sampleDownload.path());
      const sampleImage = await sharp(sampleBytes).metadata();
      assert.deepEqual([sampleImage.format, sampleImage.width, sampleImage.height], ['jpeg', 1024, 701]);
      assert(await credit.isVisible(), 'Sample credit must remain visible after export');
      await photo.setInputFiles(file);
      await tool.locator('[data-tool-output][data-state="ready"]').waitFor();
      assert.equal(await credit.count(), 0, 'Sample credit must not label a replacement photo');
      report.controls.push({name:'licensed sample',ok:true,detail:'One-click correction, persistent credit and replacement'});
      report.downloads.push({name:'sample JPEG',ok:true,type:'JPEG',bytes:sampleBytes.length});
      for (const route of ['/', '/pricing/', '/contact/', '/privacy/', '/terms/', '/refund/']) {
        await page.goto(new URL(route,origin).href);
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) report.overflow.push(`${route} @ ${mobile?390:1440}`);
      }
    } finally { await page.close(); }
  }
} catch (error) {
  report.controls.push({name:'live walkthrough',ok:false,detail:String(error)});
  process.exitCode = 1;
} finally { await browser.close(); }
if (report.overflow.length || report.consoleErrors.length || report.failedRequests.length) process.exitCode = 1;
console.log(`VERIFY_LIVE ${JSON.stringify(report)}`);
