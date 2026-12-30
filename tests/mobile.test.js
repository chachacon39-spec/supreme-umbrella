/* Mobile tools-pane reachability (390px).
 *
 * Reported Dec 30, 2026 from the Android app: "you can't see the
 * paraphraser or the summarizer" / "you can see part of it, but not all
 * the way and it doesn't let you scroll down." The desktop shell is a
 * fixed-height app with internally scrolling panes; stacked in a column
 * on a phone it clipped the right/tools pane with no scroll path to the
 * rest. The narrow layout now uses one page scroll. This test drives the
 * studio at phone width, opens the Tools tab, and proves the Summariser
 * and Paraphraser sections can be scrolled fully into view. */
'use strict';

var path = require('path');
var { chromium } = require('playwright');
var { createSuite } = require('./harness');

var APP_URL = 'file://' + path.join(__dirname, '..', 'index.html');

async function run() {
  var t = createSuite('mobile');
  var browser = await chromium.launch();

  try {
    await t.section('390px: tools pane scrolls fully into view', async function () {
      var page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      var errors = [];
      page.on('pageerror', function (e) { errors.push(e.message); });
      await page.goto(APP_URL);
      await page.waitForTimeout(500);
      var startEmpty = page.locator('.modal-foot .btn', { hasText: 'Start empty' });
      if (await startEmpty.count()) await startEmpty.click();
      await page.waitForTimeout(150);

      await page.locator('.board-bar .btn', { hasText: 'Sample assignment' }).click();
      await page.waitForTimeout(500);
      await page.locator('.style-card .btn', { hasText: 'Start draft' }).first().click();
      await page.waitForTimeout(800);
      var confirm = page.locator('.modal-foot .btn', { hasText: 'Replace draft' });
      if (await confirm.count()) { await confirm.click(); await page.waitForTimeout(600); }

      /* The Tools tab is tappable at phone width. */
      var toolsTab = page.locator('.pane-right button', { hasText: 'Tools' }).first();
      await toolsTab.scrollIntoViewIfNeeded();
      await toolsTab.click();
      await page.waitForTimeout(400);

      var paneText = await page.locator('.pane-right').innerText();
      t.includes(paneText.toLowerCase(), 'summariser', 'Tools tab shows the Summariser');
      t.includes(paneText.toLowerCase(), 'paraphraser', 'Tools tab shows the Paraphraser');

      /* The page itself scrolls (one scroll container), and scrolling to
         the very bottom brings the end of the tools pane on screen —
         nothing is clipped below a fixed-height shell. */
      var metrics = await page.evaluate(function () {
        var pane = document.querySelector('.pane-right');
        var before = window.scrollY;
        window.scrollTo(0, document.documentElement.scrollHeight);
        var rect = pane.getBoundingClientRect();
        return {
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight,
          scrolledTo: window.scrollY,
          before: before,
          paneBottom: rect.bottom,
          paneHeight: rect.height,
          docWidth: document.documentElement.scrollWidth,
          winWidth: window.innerWidth
        };
      });
      t.atLeast(metrics.scrollHeight, metrics.innerHeight + 200,
        'the page is taller than the phone viewport (it can scroll)');
      t.atLeast(metrics.scrolledTo, 200, 'scrolling actually moves the page');
      t.equal(metrics.paneBottom <= metrics.innerHeight + 2, true,
        'the bottom of the tools pane reaches the screen (paneBottom=' +
        Math.round(metrics.paneBottom) + ', viewport=' + metrics.innerHeight + ')');
      t.equal(metrics.docWidth, metrics.winWidth, 'no horizontal scrolling at 390px');

      /* Both tool sections are individually reachable. Pick the actual
         section heading (.section-title with exact text), not any leaf
         mentioning the word. Scroll it to the centre of the viewport:
         the default block:'start' aligns the heading's top edge with
         the viewport top, where sub-pixel layout rounding can leave
         rect.top a fraction below zero (observed -0.14 to -0.5px
         locally; CI font metrics made it fail outright) even though
         the heading is fully on screen. Centring plus waiting for the
         scroll/layout to settle keeps the assertion honest — the whole
         heading must end up inside the 390x844 viewport. */
      var summariser = page.locator('.pane-right', { hasText: 'Summariser' }).first();
      await summariser.scrollIntoViewIfNeeded();
      var paraphraser = await page.evaluate(async function () {
        var head = Array.prototype.slice
          .call(document.querySelectorAll('.pane-right .section-title'))
          .filter(function (e) { return e.textContent.trim() === 'Paraphraser'; })[0];
        if (!head) return { visible: false, top: null, bottom: null };
        var rect = null;
        for (var attempt = 0; attempt < 20; attempt++) {
          head.scrollIntoView({ block: 'center' });
          await new Promise(function (resolve) {
            requestAnimationFrame(function () { requestAnimationFrame(resolve); });
          });
          rect = head.getBoundingClientRect();
          if (rect.top >= 0 && rect.bottom <= window.innerHeight) break;
        }
        return {
          visible: rect.top >= 0 && rect.bottom <= window.innerHeight,
          top: Math.round(rect.top),
          bottom: Math.round(rect.bottom)
        };
      });
      t.equal(paraphraser.visible, true,
        'Paraphraser heading scrolls fully into view (top=' + paraphraser.top +
        ', bottom=' + paraphraser.bottom + ', viewport=844)');
      t.equal(errors.length, 0, 'no page errors at 390px: ' + errors.join(' | '));
      await page.close();
    });
  } finally {
    await browser.close();
  }

  return t.summary();
}

if (require.main === module) {
  run().then(function (s) { process.exit(s.failed ? 1 : 0); });
}

module.exports = { name: 'mobile', run: run };
