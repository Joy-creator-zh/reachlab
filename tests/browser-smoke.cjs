'use strict';

const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.REACHLAB_PLAYWRIGHT_PATH || 'playwright');

async function verifyBrowser() {
  const browser = await chromium.launch({
    executablePath: process.env.REACHLAB_CHROME || undefined,
    headless: true,
    chromiumSandbox: true,
  });
  const url = pathToFileURL(resolve(__dirname, '..', 'index.html')).href;
  const errors = [];
  try {
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 932 } });
    desktop.on('pageerror', error => errors.push(error.message));
    await desktop.goto(url);
    const status = desktop.locator('#result-title');
    assert.equal(await status.textContent(), 'Path found');
    assert.equal(await desktop.locator('#nodes').textContent(), '323');
    assert.equal(await desktop.locator('#clearance').textContent(), '3.04 mm');
    if (process.env.REACHLAB_SCREENSHOT) {
      await desktop.screenshot({ path: process.env.REACHLAB_SCREENSHOT });
    }

    await desktop.getByRole('button', { name: 'Direct', exact: true }).click();
    assert.equal(await status.textContent(), 'Direct path collides');
    assert.equal(await desktop.getByRole('button', { name: 'Replay path' }).isDisabled(), true);
    await desktop.getByRole('button', { name: 'A* search' }).click();
    assert.equal(await status.textContent(), 'Path found');

    const slider = desktop.getByRole('slider', { name: 'Trajectory progress' });
    await slider.focus();
    await desktop.keyboard.press('End');
    assert.equal(await desktop.locator('#progress').textContent(), '100%');
    await desktop.getByRole('button', { name: 'Replay path' }).click();
    await desktop.waitForFunction(() => Number(document.querySelector('#scrub').value) > 0);
    await desktop.getByRole('button', { name: 'Pause path' }).click();
    const paused = await slider.inputValue();
    await desktop.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await slider.inputValue(), paused);

    await desktop.getByRole('button', { name: 'Clear path' }).click();
    assert.equal(await status.textContent(), 'Path found');
    assert.equal(await desktop.locator('#nodes').textContent(), '0');
    await desktop.getByRole('button', { name: 'Out of reach' }).click();
    assert.equal(await status.textContent(), 'Target out of reach');

    const x = desktop.getByLabel('Target X');
    const y = desktop.getByLabel('Target Y');
    await x.fill('');
    await desktop.getByRole('button', { name: 'Set target' }).click();
    assert.equal(await x.getAttribute('aria-invalid'), 'true');
    await x.fill('1.38');
    await y.fill('-0.12');
    await y.press('Enter');
    assert.equal(await status.textContent(), 'Target pose in collision');
    await desktop.locator('#workspace').click({ position: { x: 400, y: 200 } });
    assert.notEqual(await x.inputValue(), '1.38');

    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    });
    mobile.on('pageerror', error => errors.push(error.message));
    await mobile.goto(url);
    assert.equal(await mobile.locator('#result-title').textContent(), 'Path found');
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    await mobile.getByRole('button', { name: 'Replay path' }).click();
    assert.equal(await mobile.locator('#progress').textContent(), '100%');
    await mobile.getByRole('button', { name: 'Replay path' }).click();
    assert.equal(await mobile.locator('#progress').textContent(), '0%');
    assert.deepEqual(errors, []);
    console.log('Desktop and mobile browser checks passed: planner controls, keyboard target and scrub, playback, reduced motion, and layout.');
  } finally {
    await browser.close();
  }
}

verifyBrowser().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
