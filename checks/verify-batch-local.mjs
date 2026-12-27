// Run after npm run build. No remote resources or intercepted responses.
import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {spawn, execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {chromium, webkit} from 'playwright';
import {unzipSync} from 'fflate';
import sharp from 'sharp';

const state = await mkdtemp(join(tmpdir(), 'batch-check-'));
const wrangler = ['node_modules/wrangler/bin/wrangler.js'];
const local = ['--env', 'preview', '--local', '--persist-to', state];
let worker;
try {
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  const now = Math.floor(Date.now()/1000);
  const seed = join(state, 'seed.sql');
  await writeFile(seed, `${await readFile('migrations/0003_batch.sql', 'utf8')}
    INSERT INTO accounts VALUES ('local','local','batch@example.invalid',${now});
    INSERT INTO sessions VALUES ('${hash}','local',${now+3600});
    INSERT INTO plans (account_id,provider_subscription_ref,provider_buyer_ref,tier,interval,paid_from,paid_until,quota_anchor,status) VALUES ('local','local-sub','local-buyer','plus','month',${now-60},${now+3600},${now-60},'active');
  `);
  execFileSync(process.execPath, [...wrangler, 'd1', 'execute', 'DB', ...local, '--file', seed]);
  worker = spawn(process.execPath, [...wrangler, 'dev', ...local, '--ip', '127.0.0.1', '--port', '0'], {detached:true, stdio:['ignore','pipe','inherit']});
  let origin;
  for await (const chunk of worker.stdout.iterator({destroyOnReturn:false})) {
    origin = String(chunk).match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    if (origin) break;
  }
  assert(origin, 'Local Worker did not start');
  worker.stdout.resume();
  const paths = ['public/images/focus-edge.jpg','public/images/movement-trails.jpg'];
  const tiny = await Promise.all(paths.map(async (path,i) => ({name:`tiny-${i}.png`,mimeType:'image/png',buffer:await sharp(path).resize(32,24,{fit:'fill'}).png().toBuffer()})));
  assert(!tiny[0].buffer.equals(tiny[1].buffer));
  for (const [engine,driver] of Object.entries({chromium,webkit})) {
    const browser = await driver.launch();
    try {
      const guest = await browser.newPage();
      await guest.goto(origin);
      const denied = await guest.evaluate(async id => {
        const res = await fetch('/api/batch/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reserve',request_id:id,count:2})});
        return [res.status,JSON.parse(await res.text().then(text => { if (!text.startsWith("{")) throw new Error(text); return text; })).error];
      },randomUUID());
      assert.deepEqual(denied,[401,'sign_in_required']);
      const batch = guest.locator('[data-tool="correct-batch"]');
      await batch.locator('summary').click();
      await batch.locator('input[type=file]').setInputFiles(tiny);
      await batch.locator('[data-tool-primary]').click();
      await batch.getByText(/requires an active subscription/).waitFor();
      assert.equal(await batch.locator('[data-batch-preview]').count(),0);
      await guest.close();
      for (const [size,files] of Object.entries({tiny,full:paths})) {
        const page = await browser.newPage({acceptDownloads:true});
        await page.context().addCookies([{name:'shipsite_session',value:token,url:origin,httpOnly:true}]);
        const calls = [];
        page.on("pageerror", err => console.error(err));
        page.on("console", msg => { if (msg.type() === "error") console.error(msg.text()); });
        const exportStatuses = [];
        page.on('response', res => { if (new URL(res.url()).pathname === '/api/batch/export') exportStatuses.push(res.status()); });
        page.on('request', req => {if(new URL(req.url()).pathname === '/api/batch/export') calls.push(req.postDataJSON());});
        await page.goto(origin);
        const tool = page.locator('[data-tool="correct-batch"]');
        await tool.locator('summary').click();
        const chooser = page.waitForEvent('filechooser');
        await tool.locator('label[for="batch-photos"]').click();
        await (await chooser).setFiles(files);
        assert.equal(await tool.locator('input[type=file]').evaluate(el => el.files.length),2);
        const plan = page.waitForResponse(r => new URL(r.url()).pathname === '/api/pay/plan');
        const started = performance.now();
        await tool.locator('[data-tool-primary]').click();
        assert.equal((await (await plan).json()).batch_allowed,true);
        await tool.locator('[data-tool-output][data-state="success"]').waitFor({timeout:120000});
        const correctedMs = Math.round(performance.now()-started);
        const previews = tool.locator('[data-batch-preview]');
        assert.equal(await previews.count(),2);
        for (let i=0;i<2;i++) {
          await previews.nth(i).click();
          assert.equal(await previews.nth(i).getAttribute('aria-pressed'),'true');
        }
        const [download] = await Promise.all([page.waitForEvent('download', {timeout:10000}).catch(async err => { console.error(await tool.innerText()); throw err; }),tool.getByRole('button',{name:'Export ZIP',exact:true}).click({timeout:8000})]);
        const entries = Object.values(unzipSync(await readFile(await download.path())));
        assert.equal(entries.length,2);
        const dimensions = [];
        for (let i=0;i<2;i++) {
          const {info} = await sharp(entries[i]).raw().toBuffer({resolveWithObject:true});
          const source = await sharp(size === 'tiny' ? files[i].buffer : files[i]).metadata();
          assert.deepEqual([info.width,info.height],[source.width,source.height]);
          dimensions.push([info.width,info.height]);
        }
        assert.deepEqual(calls.map(c => c.action),['reserve','confirm']);
        for (const c of calls) {
          assert.deepEqual(Object.keys(c).sort(),['action','count','request_id']);
          assert.equal(c.count,2);
          assert.match(c.request_id,/^[a-f0-9-]{36}$/);
        }
        assert.equal(calls[0].request_id,calls[1].request_id);
        console.log(JSON.stringify({engine,size,dimensions,correctedMs,totalMs:Math.round(performance.now()-started),guestStatus:denied[0],bodyFields:Object.keys(calls[0]),actions:calls.map(c=>c.action)}));
        await page.close();
      }
    } finally {await browser.close();}
  }
} finally {if (worker && worker.exitCode === null && worker.signalCode === null) {
    const exited = once(worker, 'exit');
    process.kill(-worker.pid, 'SIGTERM');
    await exited;
  }
  await rm(state, {recursive:true, force:true});}
