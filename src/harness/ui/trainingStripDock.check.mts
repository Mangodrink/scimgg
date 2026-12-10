/** Opt-in rendered regression on the running harness. No cache, fight progression or camera setup.
 * npx tsx src/harness/ui/trainingStripDock.check.mts http://127.0.0.1:5173 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:5173');
assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use the local harness.');
const browser = await chromium.launch({ chromiumSandbox: true });
try {
  for (const [state, open, expected] of [
    ['slip-later', 'settings', '.controls-overlay.open'],
    ['guided-refusal', 'plugins', '.plugins-overlay.open'],
    ['report-many', 'settings,plugins,menu', '.launcher-pane[data-pane="menu"]'],
    ['report-next-tell', 'practice', '.launcher-pane[data-pane="practice"]'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const url = new URL('/ui-harness.html', base);
    url.search = new URLSearchParams({ trainingStrip: state, open, chrome: '0' }).toString();
    await page.goto(url.href);
    await page.locator('body[data-harness-ready=true] .training-strip').waitFor();
    await page.locator(expected).waitFor();
    const check = async () => {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => Number(a.effect?.getComputedTiming().endTime) < 1500)
            .map((a) => a.finished),
        );
      });
      await page.locator('.training-strip').waitFor();
      const collisions = await page.locator('.training-strip').evaluate((book) => {
        const r = book.getBoundingClientRect();
        return [
          ...document.querySelectorAll(
            '.controls-overlay.open,.plugins-overlay.open,.launcher-pane,[data-hud-panel],.chatbox',
          ),
        ]
          .filter((el) => {
            const b = el.getBoundingClientRect();
            return b.width && b.height && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
          })
          .map((el) => el.className || el.getAttribute('data-tutorial'));
      });
      assert.deepEqual(collisions, [], `${state}, ${open}: overlapping panel`);
    };
    await check();
    if (open === 'practice') {
      await page.locator('[data-tutorial="practice-launcher"]').click();
      await page.locator('.launcher-pane[data-pane="practice"]').waitFor({ state: 'detached' });
      await check();
    }
    await page.close();
    console.log(`${state}, ${open}: clear`);
  }
} finally {
  await browser.close();
}
