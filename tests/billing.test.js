/* Pro unlock / billing bridge tests.
 *
 * The Android wrapper exposes window.QLBillingBridge (Google Play Billing)
 * and pushes state through window.__qlBillingStateChanged. These tests mock
 * that bridge in a real browser and check the Help section's Pro entry
 * point in its three states: no bridge (plain browser), bridge with the
 * product available, and entitled. No features are gated on Pro yet. */
'use strict';

var path = require('path');
var { chromium } = require('playwright');
var { createSuite } = require('./harness');

var APP_URL = 'file://' + path.join(__dirname, '..', 'index.html');

async function openHelp(page) {
  await page.goto(APP_URL);
  await page.waitForTimeout(500);
  var startEmpty = page.locator('.modal-foot .btn', { hasText: 'Start empty' });
  if (await startEmpty.count()) await startEmpty.click();
  await page.waitForTimeout(150);
  await page.locator('#topbar .btn', { hasText: 'Help' }).click();
  await page.waitForTimeout(300);
}

async function run() {
  var t = createSuite('billing');
  var browser = await chromium.launch();

  try {
    await t.section('plain browser: no bridge, points at the Android app', async function () {
      var page = await browser.newPage();
      var errors = [];
      page.on('pageerror', function (e) { errors.push(e.message); });
      await openHelp(page);
      var section = await page.locator('#pro-section').innerText();
      t.includes(section, 'Quill & Ledger Pro', 'Pro section is in Help');
      t.includes(section, '$6.99', 'price is shown');
      t.includes(section, 'Android app', 'browser fallback mentions the Android app');
      t.equal(await page.locator('#pro-section a', { hasText: 'Get the Android app' }).count(), 1,
        'fallback links to Google Play');
      t.equal(errors.length, 0, 'no page errors without a bridge');
      await page.close();
    });

    await t.section('Android bridge: product available, purchase + restore wired', async function () {
      var page = await browser.newPage();
      await page.addInitScript(function () {
        window.__qlCalls = [];
        window.QLBillingBridge = {
          getState: function () {
            return JSON.stringify({
              available: true, connected: true, entitled: false,
              entitlementKnown: true, productId: 'quill_pro_unlock',
              productAvailable: true, price: '$6.99'
            });
          },
          purchase: function () { window.__qlCalls.push('purchase'); },
          refresh: function () { window.__qlCalls.push('refresh'); }
        };
      });
      await openHelp(page);
      var buy = page.locator('#pro-section button', { hasText: 'Unlock Pro — $6.99' });
      t.equal(await buy.count(), 1, 'Unlock Pro button shows the localized price');
      t.equal(await buy.isDisabled(), false, 'Unlock Pro button is enabled');
      await buy.click();
      await page.locator('#pro-section button', { hasText: 'Restore purchase' }).click();
      var calls = await page.evaluate(function () { return window.__qlCalls; });
      t.includes(calls.join(','), 'purchase', 'buy button calls bridge.purchase()');
      t.includes(calls.join(','), 'refresh', 'restore button calls bridge.refresh()');
      await page.close();
    });

    await t.section('entitled state push re-renders the section', async function () {
      var page = await browser.newPage();
      await page.addInitScript(function () {
        window.QLBillingBridge = {
          getState: function () {
            return JSON.stringify({
              available: true, connected: true, entitled: false,
              entitlementKnown: false, productId: 'quill_pro_unlock',
              productAvailable: false
            });
          },
          purchase: function () {},
          refresh: function () {}
        };
      });
      await openHelp(page);
      var buy = page.locator('#pro-section button', { hasText: 'coming soon' });
      t.equal(await buy.count(), 1, 'product not in Play Console yet shows coming soon');
      t.equal(await buy.isDisabled(), true, 'coming-soon button is disabled');

      await page.evaluate(function () {
        window.__qlBillingStateChanged({
          available: true, connected: true, entitled: true,
          entitlementKnown: true, productId: 'quill_pro_unlock',
          productAvailable: true, price: '$6.99'
        });
      });
      await page.waitForTimeout(150);
      var section = await page.locator('#pro-section').innerText();
      t.includes(section, 'Pro is unlocked', 'entitled push shows unlocked state');
      var entitled = await page.evaluate(function () { return window.FW.pro.isEntitled(); });
      t.equal(entitled, true, 'FW.pro.isEntitled() reflects the push');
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

module.exports = { name: 'billing', run: run };
