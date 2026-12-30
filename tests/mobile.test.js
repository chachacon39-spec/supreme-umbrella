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

      /* Both tool sections are individually reachable. */
      var summariser = page.locator('.pane-right', { hasText: 'Summariser' }).first();
      await summariser.scrollIntoViewIfNeeded();
      var paraphraserVisible = await page.evaluate(function () {
        var els = Array.prototype.slice.call(document.querySelectorAll('.pane-right *'));
        var head = els.filter(function (e) {
          return e.children.length === 0 && /paraphraser/i.test(e.textContent);
        })[0];
        if (!head) return false;
        head.scrollIntoView();
        var r = head.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      });
      t.equal(paraphraserVisible, true, 'Paraphraser heading scrolls fully into view');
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
