import { test, expect } from '@playwright/test';
import { freezeActivity } from './fixed-activity.js';

test.beforeEach(async ({ page }) => freezeActivity(page));

// Interactive states the full-page screenshots don't cover: hovers, the open mobile
// menu, the resume accordion, and the case-study scrollspy.
// Each test drives the page into a state and screenshots the viewport.

const MASK = ['video', 'img[src$=".gif"]', '[data-animation-type="lottie"]', '.loop-text-wrapper', '.efx-wrap'];

async function open(page, path) {
  await page.goto(path, { waitUntil: 'load' });
  // A streaming video can keep the network busy for good (videos are masked), so cap the wait.
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page
    .waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15_000 })
    .catch(() => {});
  await page.waitForTimeout(2500); // reveal sequence
}

async function shot(page, name) {
  await page.mouse.move(0, 0, { steps: 1 }).catch(() => {});
  await expect(page).toHaveScreenshot(name, { mask: MASK.map((s) => page.locator(s)) });
}

test.describe('desktop states', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'desktop only'));

  test('home portrait in a low window', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await open(page, 'index.html');
    const frame = page.locator('.header-title-wrap > .div-block');
    const edges = () => frame.evaluate((f) => {
      const a = f.getBoundingClientRect(), b = f.querySelector('img').getBoundingClientRect();
      return [a.top, a.bottom, b.top, b.bottom].map(Math.round);
    });
    expect(await edges()).toEqual([106, 676, 106, 906]);  // 24px above the window's bottom
    await shot(page, 'home-portrait-low-window.png');
    await page.evaluate(() => window.scrollTo(0, 100));
    await expect.poll(edges).toEqual([6, 676, 6, 806]);   // the edge stands still, the photo moves
    await page.evaluate(() => window.scrollTo(0, 400));
    await expect.poll(edges).toEqual([-294, 506, -294, 506]); // all of it uncovered
  });

  test('nav CTA hover', async ({ page }) => {
    await open(page, 'index.html');
    await page.locator('.nav-button-wrap .main-button').hover();
    await page.waitForTimeout(1200);
    await expect(page).toHaveScreenshot('nav-cta-hover.png', { clip: { x: 0, y: 0, width: 1440, height: 140 } });
  });

  test('nav link hover', async ({ page }) => {
    await open(page, 'index.html');
    await page.locator('.nav-link').nth(1).hover();
    await page.waitForTimeout(1000);
    await expect(page).toHaveScreenshot('nav-link-hover.png', { clip: { x: 0, y: 0, width: 1440, height: 140 } });
  });

  test('project card hover with cursor', async ({ page }) => {
    await open(page, 'index.html');
    const card = page.locator('.work-link').first();
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const box = await card.boundingBox();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 5 });
    await page.waitForTimeout(1200);
    await expect(page).toHaveScreenshot('project-card-hover.png', { mask: MASK.map((s) => page.locator(s)) });
  });

  test('footer social + back-to-top hover', async ({ page }) => {
    await open(page, 'index.html');
    await page.locator('.social-link').first().scrollIntoViewIfNeeded();
    await page.locator('.social-link').first().hover();
    await page.waitForTimeout(1000);
    await expect(page).toHaveScreenshot('footer-social-hover.png', { mask: MASK.map((s) => page.locator(s)) });
  });

  test('resume accordion collapsed', async ({ page }) => {
    await open(page, 'resume.html');
    await page.locator('.rsm-sec-head').first().click();
    await page.waitForTimeout(1000);
    await shot(page, 'resume-accordion.png');
  });

  test('activity section, Working with AI tab', async ({ page }) => {
    await open(page, 'index.html');
    const section = page.locator('#activity');
    await section.scrollIntoViewIfNeeded();
    await page.locator('#activity-tab-ai').click();
    await page.mouse.move(5, 600); // off the tabs, so no hover transition is caught mid-way
    await page.waitForTimeout(1200);
    await expect(section.locator('.container-large')).toHaveScreenshot('activity-ai-tab.png'); // skip the section's top padding: the hero's rotating badge overlaps it
  });

  test('case study scrollspy', async ({ page }) => {
    await open(page, 'projects/rdir-fintech-copy.html');
    const section = page.locator('[data-section]').nth(2);
    await section.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(1500);
    await shot(page, 'case-study-scrollspy.png');
  });

  test('case study image zoom', async ({ page }) => {
    await open(page, 'projects/rdir-fintech-copy.html');
    const button = page.getByRole('button', { name: 'View full screen: Benchmarking' });
    await button.scrollIntoViewIfNeeded();
    await button.click();
    const dialog = page.locator('.img-zoom');
    const big = dialog.locator('.img-zoom-frame img');
    await expect.poll(() => big.evaluate((i) => i.complete && i.currentSrc)).toContain('-1800.');
    await page.waitForTimeout(600);
    await shot(page, 'case-image-zoom-fit.png');
    await page.mouse.click(600, 400); // on the image: actual size
    await page.waitForTimeout(600);
    expect((await big.boundingBox()).width).toBe(1800);
    await shot(page, 'case-image-zoom-actual.png');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('case study video zoom', async ({ page }) => {
    await open(page, 'projects/rdir-fintech-copy.html');
    const video = page.locator('.project-image video').first();
    const button = page.locator('.project-image:has(video) .img-zoom-open').first();
    await button.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((v) => v.currentTime)).toBeGreaterThan(0.3);
    const before = await video.evaluate((v) => { window.__v = v; return v.currentTime; });
    await button.click();
    const inViewer = await page.evaluate(() => {
      const v = document.querySelector('.img-zoom-frame video');
      return { same: v === window.__v, time: v.currentTime, paused: v.paused };
    });
    expect(inViewer.same).toBe(true);
    expect(inViewer.paused).toBe(false);
    expect(inViewer.time).toBeGreaterThanOrEqual(before); // plays on, doesn't start over
    await page.locator('[data-zoom-toggle]').click();
    await page.waitForTimeout(600);
    expect((await page.locator('.img-zoom-frame').boundingBox()).width).toBe(2134); // the file's own width
    await page.keyboard.press('Escape');
    await expect(page.locator('.img-zoom')).toBeHidden();
    expect(await page.evaluate(() => window.__v.closest('.media-wrapper') !== null && !window.__v.paused)).toBe(true);
    await expect(page.locator('.project-image canvas')).toHaveCount(0);
  });

});

test.describe('dark mode', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'desktop only'));

  test('home, system dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page, 'index.html');
    await shot(page, 'dark-home.png');
  });

  test('case study metrics, system dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page, 'projects/rdir-fintech-copy.html');
    await page.locator('.two-column-text-copy').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    await shot(page, 'dark-case-metrics.png');
  });

  test('footer, system dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page, 'index.html');
    await page.locator('.footer-top-content').scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    await shot(page, 'dark-footer.png');
  });

  test('switch to dark from a light system, kept on the next page', async ({ page }) => {
    await open(page, 'index.html');
    await page.locator('.theme-switch-trigger').click();
    await page.mouse.move(700, 500);
    await page.waitForTimeout(900);
    await expect(page.locator('html')).toHaveClass(/is-dark/);
    await expect(page).toHaveScreenshot('theme-switch-dark.png', { clip: { x: 0, y: 0, width: 1440, height: 140 } });
    await open(page, 'resume.html');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveClass(/is-dark/);
  });

  test('switch to light from a dark system is remembered', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page, 'index.html');
    await expect(page.locator('html')).toHaveClass(/is-dark/);
    await page.locator('.theme-switch-trigger').click();
    await page.waitForTimeout(900);
    await expect(page.locator('html')).not.toHaveClass(/is-dark/);
    await open(page, 'resume.html');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveClass(/is-dark/);
  });
});

test.describe('mobile states', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'mobile', 'mobile only'));

  test('mobile menu open', async ({ page }) => {
    await open(page, 'index.html');
    await page.locator('.menu-button').click();
    await page.waitForTimeout(1500);
    await shot(page, 'mobile-menu-open.png');
  });

  test('activity section on mobile', async ({ page }) => {
    await open(page, 'index.html');
    const section = page.locator('#activity');
    await section.scrollIntoViewIfNeeded();
    await page.locator('#activity-tab-ai').click();
    await page.waitForTimeout(1200);
    await expect(section.locator('.container-large')).toHaveScreenshot('activity-mobile.png');
  });

  test('mobile menu open on case study', async ({ page }) => {
    await open(page, 'projects/youmap-socialmedia.html');
    await page.locator('.menu-button').click();
    await page.waitForTimeout(1500);
    await shot(page, 'mobile-menu-open-case-study.png');
  });

  test('case study image zoom on mobile', async ({ page }) => {
    await open(page, 'projects/rdir-fintech-copy.html');
    const button = page.getByRole('button', { name: 'View full screen: Benchmarking' });
    await button.scrollIntoViewIfNeeded();
    await button.tap();
    const big = page.locator('.img-zoom-frame img');
    await expect.poll(() => big.evaluate((i) => i.complete && i.currentSrc)).toContain('-1800.');
    await page.waitForTimeout(600);
    await shot(page, 'mobile-case-image-zoom.png');
    await page.locator('[data-zoom-close]').tap();
    await expect(page.locator('.img-zoom')).toBeHidden();
  });
});
