const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ffmpeg = require('ffmpeg-static');
const project = path.resolve(__dirname, '..');
const work = path.join(project, '.test-output');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-studio-ui-'));
const launchOptions = { args: [...(process.env.BLUR_STUDIO_EXECUTABLE ? [] : [project]), `--user-data-dir=${profile}`], executablePath: process.env.BLUR_STUDIO_EXECUTABLE || undefined, cwd: project, timeout: 30000 };
fs.mkdirSync(work, { recursive: true });
const fixture = path.join(work, 'test-video.mp4'), exported = path.join(work, 'ui-export.mp4');
function ff(args) { execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args]); }
ff(['-f', 'lavfi', '-i', 'testsrc2=size=960x540:duration=6:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', fixture]);
(async () => {
  let app = await electron.launch(launchOptions), page;
  const errors = [];
  async function getPage() {
    const page = await app.firstWindow({ timeout: 30000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', dialog => dialog.accept());
    return page;
  }
  async function chooseFile(file) { await app.evaluate(({ dialog }, value) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [value] }); }, file); }
  async function draw(rect) {
    const stage = await page.locator('#stage').boundingBox();
    await page.mouse.move(stage.x + stage.width * rect.x, stage.y + stage.height * rect.y); await page.mouse.down();
    await page.mouse.move(stage.x + stage.width * (rect.x + rect.w), stage.y + stage.height * (rect.y + rect.h), { steps: 8 }); await page.mouse.up();
  }
  try {
    page = await getPage(); await page.screenshot({ path: path.join(work, 'welcome.png') });
    await chooseFile(fixture); await page.locator('#welcomeOpen').click();
    await page.waitForFunction(() => document.getElementById('video').readyState >= 2);
    await draw({ x: .15, y: .25, w: .4, h: .4 }); assert.equal(await page.locator('.region').count(), 1);
    await page.locator('#startTime').fill('1'); await page.locator('#startTime').press('Tab'); await page.locator('#endTime').fill('4'); await page.locator('#endTime').press('Tab');
    const initial = await page.locator('.region').boundingBox();
    await page.locator('.region').hover({ position: { x: initial.width / 2, y: initial.height / 2 } }); await page.mouse.down(); await page.mouse.move(initial.x + initial.width / 2 + 25, initial.y + initial.height / 2 + 10, { steps: 5 }); await page.mouse.up();
    const moved = await page.locator('.region').boundingBox(); assert.ok(moved.x > initial.x + 20, 'box moves');
    const corner = await page.locator('.handle[data-corner="se"]').boundingBox(); await page.mouse.move(corner.x + 7, corner.y + 7); await page.mouse.down(); await page.mouse.move(corner.x + 37, corner.y + 27, { steps: 4 }); await page.mouse.up();
    assert.ok((await page.locator('.region').boundingBox()).width > moved.width + 20, 'box resizes');
    const endHandle = await page.locator('.bar-handle.end').boundingBox(); await page.mouse.move(endHandle.x + 5, endHandle.y + 10); await page.mouse.down(); await page.mouse.move(endHandle.x + 75, endHandle.y + 10, { steps: 8 }); await page.mouse.up();
    assert.ok(Number(await page.locator('#endTime').inputValue()) > 4.2, 'timeline end stretches');
    await page.locator('#undoButton').click(); assert.equal(Number(await page.locator('#endTime').inputValue()), 4); await page.locator('#redoButton').click(); assert.ok(Number(await page.locator('#endTime').inputValue()) > 4.2);
    const originalWidth = await page.locator('#timeline').evaluate(el => el.getBoundingClientRect().width); await page.locator('#zoomIn').click();
    assert.ok(await page.locator('#timeline').evaluate(el => el.getBoundingClientRect().width) > originalWidth * 1.4, 'zoom expands timeline');
    const viewport = await page.locator('#timelineViewport').boundingBox(); await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + 20); await page.keyboard.down(process.platform === 'darwin' ? 'Meta' : 'Control'); await page.mouse.wheel(0, -100); await page.keyboard.up(process.platform === 'darwin' ? 'Meta' : 'Control');
    await page.waitForFunction(width => document.getElementById('timeline').getBoundingClientRect().width > width * 2, originalWidth); await page.locator('#zoomFit').click();
    await page.locator('#drawButton').click(); await draw({ x: .68, y: .15, w: .22, h: .2 }); assert.equal(await page.locator('.region').count(), 2);
    await page.locator('#startTime').fill('0'); await page.locator('#startTime').press('Tab');
    const ruler = await page.locator('#ruler').boundingBox(); await page.mouse.click(ruler.x + ruler.width * .4, ruler.y + 10); await page.waitForFunction(() => Math.abs(document.getElementById('video').currentTime - 2.4) < .1);
    await page.locator('summary').filter({ hasText: 'Movement' }).click(); await page.locator('#addPoint').click(); await page.mouse.click(ruler.x + ruler.width * .6, ruler.y + 10); await page.locator('#drawButton').focus(); await page.keyboard.press('Alt+ArrowRight');
    assert.ok(await page.locator('.position-marker').count() >= 2, 'moving a tracked box adds a position point'); await page.locator('summary').filter({ hasText: 'Movement' }).click();
    await page.screenshot({ path: path.join(work, 'editor.png') });
    await page.locator('#playButton').click(); await page.waitForFunction(() => !document.getElementById('video').paused); await page.locator('#playButton').click();
    await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, exported);
    await page.locator('#exportButton').click(); await page.locator('#revealExport').waitFor({ state: 'visible', timeout: 60000 }); assert.ok(fs.statSync(exported).size > 10000); await page.locator('#closeExport').click();
    const originalSize = fs.statSync(fixture).size; await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, fixture); await page.locator('#exportButton').click();
    await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Choose a different name')); assert.equal(fs.statSync(fixture).size, originalSize);
    await page.locator('#homeButton').click(); assert.equal(await page.locator('.project-card').count(), 1); await page.screenshot({ path: path.join(work, 'home.png') });
    await app.close(); app = await electron.launch(launchOptions); page = await getPage();
    await page.locator('.project-open').click(); await page.waitForFunction(() => document.getElementById('video').readyState >= 2); assert.equal(await page.locator('.region').count(), 2); assert.ok(await page.locator('.position-marker').count() >= 2);
    const before = await page.locator('#video').evaluate(el => el.currentTime); await page.locator('#forwardButton').click(); await page.waitForFunction(before => document.getElementById('video').currentTime > before, before);
    assert.ok(Math.abs((await page.locator('#video').evaluate(el => el.currentTime)) - (Math.round(before * 24) + 1) / 24) < .001, 'source frame rate controls frame stepping');
    const readability = await page.evaluate(() => {
      const problems = [], luminance = rgb => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
      for (const selector of ['.tick', '.viewer-top', '.viewer-bottom', '.time-fields label', '.area-item', '.text-button', '.timeline-footer']) for (const el of document.querySelectorAll(selector)) {
        if (!el.checkVisibility() || el.disabled) continue;
        const style = getComputedStyle(el); if (parseFloat(style.fontSize) < 12) problems.push(`small text: ${selector}`);
        let parent = el, background;
        while (parent) { const match = getComputedStyle(parent).backgroundColor.match(/[\d.]+/g).map(Number); if (match.length === 3 || match[3] === 1) { background = match.slice(0, 3); break; } parent = parent.parentElement; }
        const foreground = style.color.match(/[\d.]+/g).map(Number).slice(0, 3), a = luminance(foreground), b = luminance(background || [23, 25, 27]);
        if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 4.5) problems.push(`low contrast: ${selector}`);
      }
      return problems;
    }); assert.deepEqual(readability, []);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(2)); await page.waitForFunction(() => window.innerWidth < 900);
    assert.ok(await page.locator('#exportButton').isVisible()); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const largeCapture = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].capturePage()).toDataURL());
    fs.writeFileSync(path.join(work, 'large-text.png'), Buffer.from(largeCapture.split(',')[1], 'base64'));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
    await page.waitForFunction(() => window.innerWidth >= 1000);
    const pattern = path.join(work, 'tracking-pattern.png'), moving = path.join(work, 'moving-subject.mp4');
    ff(['-f', 'lavfi', '-i', 'testsrc=size=100x100:rate=1:duration=1', '-frames:v', '1', pattern]);
    ff(['-f', 'lavfi', '-i', 'color=c=0x26302b:s=640x360:r=20:d=3', '-loop', '1', '-i', pattern, '-filter_complex', '[0:v][1:v]overlay=x=60+60*t:y=100:shortest=1', '-t', '3', '-c:v', 'libx264', '-crf', '15', moving]);
    await chooseFile(moving); await page.locator('#openButton').click(); await page.waitForFunction(() => info?.name === 'moving-subject.mp4' && ready && !busy); await draw({ x: 60 / 640, y: 100 / 360, w: 100 / 640, h: 100 / 360 });
    await page.locator('summary').filter({ hasText: 'Movement' }).click(); await page.locator('#trackButton').click(); await page.locator('#trackingDialog').waitFor({ state: 'hidden', timeout: 60000 });
    const movement = await page.evaluate(() => areas[0].keyframes); assert.ok(movement?.length >= 2, `tracking produces movement: ${await page.locator('#toast').textContent()}`); assert.ok(movement.at(-1).x - movement[0].x > .2);
    await page.screenshot({ path: path.join(work, 'tracking.png') });
    await page.locator('#homeButton').click(); assert.equal(await page.locator('.project-card').count(), 2); await page.locator('.project-delete').first().click(); assert.equal(await page.locator('.project-card').count(), 1); assert.ok(fs.existsSync(moving));
    const portrait = path.join(work, 'portrait.avi'); ff(['-f', 'lavfi', '-i', 'testsrc2=size=240x426:duration=1:rate=15', '-c:v', 'mpeg4', portrait]);
    await chooseFile(portrait); await page.locator('#openButton').click(); await page.waitForFunction(() => document.getElementById('video').src.includes('preview-') && document.getElementById('video').readyState >= 2);
    const portraitStage = await page.locator('#stage').boundingBox(); assert.ok(portraitStage.height > portraitStage.width); assert.deepEqual(errors, []);
    console.log('Verified drawing, timing, modifier-scroll zoom, frame stepping, saved projects across restart, deletion safety, readable contrast, 200% text zoom, automatic tracking, export, and portrait playback.');
  } catch (error) { console.error(error); if (page && !page.isClosed()) await page.screenshot({ path: path.join(work, 'test-failure.png') }); throw error; }
  finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy()));
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
