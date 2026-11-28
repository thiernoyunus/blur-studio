const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createProjectStore } = require('../projects');
const project = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-timeline-test-'));
const work = path.join(project, '.test-output');
const fixture = path.join(work, 'timeline-test-video.mp4');
fs.mkdirSync(work, { recursive: true });
execFileSync(require('ffmpeg-static'), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:duration=4:rate=24', '-c:v', 'libx264', fixture]);
const file = fs.statSync(fixture);
const store = createProjectStore(profile);
const saved = store.create({ path: fixture, name: path.basename(fixture), duration: 4, width: 320, height: 180, fps: 24, codec: 'h264', fileSize: file.size, modified: file.mtimeMs });
store.save(saved.id, { areas: Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `Blur ${String(i + 1).padStart(2, '0')}`, x: .5, y: .5, w: .2, h: .2, start: .25, end: 1, strength: 24 })), position: 2, zoom: 1 });

(async () => {
  console.log('Launching the timeline test app.');
  const app = await electron.launch({ args: [...(process.env.BLUR_STUDIO_EXECUTABLE ? [] : [project]), `--user-data-dir=${profile}`], executablePath: process.env.BLUR_STUDIO_EXECUTABLE || undefined, cwd: project, timeout: 30000 });
  let page;
  async function packedRows(count) {
    assert.equal(await page.locator('.blur-row').count(), count);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.blur-row')].every(row => {
      const clips = [...row.querySelectorAll('.blur-bar')].map(bar => areas.find(a => a.id === Number(bar.dataset.id)));
      return clips.every((a, i) => i === 0 || clips[i - 1].end <= a.start);
    })), 'clips sharing a line never overlap in time');
  }
  async function visibleBar(id) {
    return page.evaluate(id => {
      const bar = document.querySelector(`.blur-bar[data-id="${id}"]`);
      const bounds = bar.getBoundingClientRect(), vertical = document.querySelector('.timeline-scroll').getBoundingClientRect(), horizontal = document.getElementById('timelineViewport').getBoundingClientRect();
      const left = Math.max(bounds.left + 1, horizontal.left + 1), right = Math.min(bounds.right - 1, horizontal.right - 1);
      const y = (bounds.top + bounds.bottom) / 2;
      return bounds.top >= vertical.top && bounds.bottom <= vertical.bottom && right > left && document.elementFromPoint((left + right) / 2, y)?.closest('.blur-bar') === bar;
    }, id);
  }
  try {
    page = await app.firstWindow({ timeout: 30000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
    page.on('pageerror', error => console.error('Page error:', error.message));
    assert.equal(fs.realpathSync(await app.evaluate(({ app }) => app.getPath('userData'))), fs.realpathSync(profile));
    assert.deepEqual((await page.pageErrors()).map(error => error.message), []);
    await page.locator('.project-open').click();
    await page.waitForFunction(() => ready && !busy);
    console.log('Opened the timeline test project.');
    await packedRows(6);
    assert.equal(await page.locator('.timeline-labels .track-label').count(), 1);
    assert.ok(await visibleBar(6), 'the last stacked bar is visible instead of clipped');
    for (const id of [1, 6]) {
      await page.locator(`.area-item[data-id="${id}"]`).click();
      await page.evaluate(() => new Promise(requestAnimationFrame));
      assert.ok(await visibleBar(id), 'the blur list reveals each stacked area');
    }
    await page.locator('#drawButton').click();
    const stage = await page.locator('#stage').boundingBox();
    await page.mouse.move(stage.x + stage.width * .1, stage.y + stage.height * .1); await page.mouse.down();
    await page.mouse.move(stage.x + stage.width * .35, stage.y + stage.height * .35, { steps: 5 }); await page.mouse.up();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.locator('.blur-bar').count(), 7);
    await packedRows(6);
    assert.equal(await page.locator('.blur-bar[data-id="7"]').evaluate(bar => bar.parentElement.dataset.lane), '0', 'a later blur reuses an earlier line');
    assert.ok(await visibleBar(7), 'drawing Blur 7 brings its actual bar into view');
    await page.locator('#startTime').fill('0.75'); await page.locator('#startTime').press('Tab');
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await packedRows(7);
    assert.ok(await visibleBar(7), 'changing timing reveals a newly needed line');
    const handle = await page.locator('.blur-bar[data-id="7"] .bar-handle.start').boundingBox();
    const timelineWidth = await page.locator('#timeline').evaluate(el => el.getBoundingClientRect().width);
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + timelineWidth * 1.25 / 4, handle.y + handle.height / 2, { steps: 8 }); await page.mouse.up();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await packedRows(6);
    assert.ok(Number(await page.locator('#startTime').inputValue()) > 1.9, 'dragging timing works across stacked lines');
    assert.ok(await visibleBar(7), 'a dragged blur remains visible after the lines collapse');
    await page.locator('#startTime').fill('1'); await page.locator('#startTime').press('Tab');
    await packedRows(6);
    assert.equal(await page.locator('.blur-bar[data-id="7"]').evaluate(bar => bar.parentElement.dataset.lane), '0', 'touching endpoints share a line');
    await page.locator('#startTime').fill('2'); await page.locator('#startTime').press('Tab');
    await page.locator('.area-item[data-id="1"]').click();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.ok(await visibleBar(1), 'selecting an earlier area reveals its row');
    for (let i = 0; i < 3; i++) await page.locator('#zoomIn').click();
    await page.evaluate(() => { document.getElementById('timelineViewport').scrollLeft = 0; });
    await page.locator('.area-item[data-id="7"]').click();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.ok(await visibleBar(7), 'selection reveals the matching bar vertically and horizontally while zoomed');
    await page.evaluate(() => { document.getElementById('timelineViewport').scrollLeft = 0; });
    await page.locator('summary').filter({ hasText: 'Style' }).click();
    await page.locator('#effect').selectOption('pixelate');
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.equal(await page.locator('#timelineViewport').evaluate(el => el.scrollLeft), 0, 'unrelated edits do not override manual timeline scrolling');
    await page.locator('#zoomFit').click();
    await page.screenshot({ path: path.join(work, 'stacked-timeline.png') });
    console.log('Verified compact stacked lines, line reuse, seven simultaneous blurs, timing edits and dragging, touching endpoints, Blur 7 visibility, zoomed selection, and preserved manual scrolling.');
  } catch (error) { console.error(error); if (page && !page.isClosed()) { console.error('Last app message:', await page.locator('#toast').textContent()); await page.screenshot({ path: path.join(work, 'timeline-failure.png') }); } throw error; }
  finally { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy())); await app.close(); fs.rmSync(profile, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
