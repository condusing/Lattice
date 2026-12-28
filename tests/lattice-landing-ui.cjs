'use strict';
// Landing page in a real browser: the kinetic headline keeps its text, the
// entry points open the workbench, sections reveal as they scroll and are
// never left hidden (reduced motion, no motion runtime), the FAQ toggles,
// and 390px has no horizontal overflow.
const test = require('node:test'), assert = require('node:assert/strict'), { chromium } = require('playwright'), { createServer } = require('node:http'), fs = require('node:fs'), path = require('node:path');
let server, browser, base;
test.before(async () => {
  server = createServer((req, res) => { const u = req.url.split('?')[0]; const f = path.join(__dirname, '..', u === '/' ? 'lattice.html' : u); try { res.end(fs.readFileSync(f)); } catch { res.statusCode = 404; res.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
test.after(async () => { await browser?.close(); await new Promise((r) => server.close(r)); });
async function open(opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 860 }, reducedMotion: 'no-preference' }, opts || {}));
  const p = await ctx.newPage(); const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', (r) => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
  await p.goto(base + '/'); await p.locator('#landing-page .ld-hero h1').waitFor({ state: 'visible' });
  return { p, ctx, errors };
}
const hiddenReveals = (p) => p.evaluate(() => [...document.querySelectorAll('#home [data-reveal]')].filter((e) => parseFloat(getComputedStyle(e).opacity) < 0.99).length);

test('kinetic headline splits into words without changing its text, and the hero counts up', async () => {
  const { p, ctx, errors } = await open();
  try {
    const h = await p.evaluate(() => { const h1 = document.querySelector('.ld-hero h1'); return { split: h1.dataset.split, words: h1.querySelectorAll('.ld-wi').length, text: h1.innerText.replace(/\s+/g, ' ').trim(), lt: document.documentElement.classList.contains('lt-motion') }; });
    assert.equal(h.lt, true); assert.equal(h.split, '1'); assert.equal(h.words, 4); assert.equal(h.text, 'Every source. One graph.');
    await p.waitForTimeout(2600);
    assert.equal(await p.locator('.ld-proof [data-count="26600"]').innerText(), '26,600');
    assert.match(await p.evaluate(() => getComputedStyle(document.querySelector('.ld-hero h1 .ld-wi')).transform), /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/, 'words land in place');
    assert.equal(await p.locator('canvas.ld-hero-accent').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('sections start hidden, reveal as they scroll in, and the header gains its scrolled state', async () => {
  const { p, ctx, errors } = await open();
  try {
    assert.ok(await hiddenReveals(p) > 20, 'below-the-fold content waits for scroll');
    assert.equal(await p.locator('.ld-top.is-scrolled').count(), 0);
    const H = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < H; y += 500) { await p.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y); await p.waitForTimeout(60); }
    await p.waitForTimeout(1500);
    assert.equal(await hiddenReveals(p), 0, 'everything revealed after scrolling through');
    assert.equal(await p.locator('.ld-top.is-scrolled').count(), 1);
    assert.ok(await p.locator('.ld-ch-fig.is-revealed').count() === 4);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('reduced motion: nothing is hidden, the headline is not split, nothing loops', async () => {
  const { p, ctx } = await open({ reducedMotion: 'reduce' });
  try {
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('lt-motion')), false);
    assert.equal(await hiddenReveals(p), 0);
    assert.equal(await p.locator('.ld-hero h1 .ld-wi').count(), 0);
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.ld-stage')).transform), 'none');
    assert.equal(await p.locator('.is-live').count(), 0);
    assert.equal(await p.evaluate(() => document.querySelector('.ld-proof [data-count="26600"]').textContent), '26,600');
  } finally { await ctx.close(); }
});

test('without the motion runtime class, revealable content is visible', async () => {
  const { p, ctx } = await open();
  try {
    await p.evaluate(() => document.documentElement.classList.remove('lt-motion'));
    await p.waitForTimeout(100);
    assert.equal(await hiddenReveals(p), 0);
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.ld-ch-fig .g-pop')).opacity), '1');
  } finally { await ctx.close(); }
});

test('every workbench entry point still opens the workbench; FAQ cards toggle', async () => {
  const { p, ctx } = await open();
  try {
    for (const sel of ['.ld-hero .ld-btn', '.ld-top .ld-open', '.ld-cta .ld-cta-btn']) {
      await p.goto(base + '/#home'); await p.locator('#landing-page').waitFor({ state: 'visible' });
      await p.locator(sel).scrollIntoViewIfNeeded(); await p.locator(sel).click();
      await p.locator('#workbench-layout').waitFor({ state: 'visible' });
      assert.equal(await p.evaluate(() => location.hash), '#workbench', sel);
      assert.equal(await p.locator('#landing-page').isHidden(), true, sel);
    }
    await p.goto(base + '/#faq'); await p.locator('#faq').waitFor({ state: 'visible' });
    const n = await p.locator('details.ld-faq-item').count();
    assert.equal(n % 6, 0); assert.equal(await p.locator('details.ld-faq-item[open]').count(), 0);
    const first = p.locator('details.ld-faq-item').first();
    await first.scrollIntoViewIfNeeded(); await p.waitForTimeout(900);
    await first.locator('summary').click(); await p.waitForTimeout(500);
    assert.equal(await first.evaluate((d) => d.open), true);
  } finally { await ctx.close(); }
});

test('390px: no horizontal overflow in light or dark, story diagrams fit', async () => {
  for (const scheme of ['light', 'dark']) {
    const { p, ctx, errors } = await open({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    try {
      await p.evaluate((t) => document.documentElement.setAttribute('data-lattice-theme', t), scheme);
      const H = await p.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < H; y += 700) { await p.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y); await p.waitForTimeout(40); }
      await p.waitForTimeout(1200);
      const r = await p.evaluate(() => {
        const W = document.documentElement.clientWidth;
        const figs = [...document.querySelectorAll('.ld-ch-fig svg')].map((s) => s.getBoundingClientRect()).filter((b) => b.right > W + 1 || b.left < -1).length;
        return { scroll: document.documentElement.scrollWidth > W, figs, h1: document.querySelector('.ld-hero h1').getBoundingClientRect().right <= W };
      });
      assert.deepEqual(r, { scroll: false, figs: 0, h1: true }, scheme);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});
