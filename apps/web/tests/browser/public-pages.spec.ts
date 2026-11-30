import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

// These checks catch hidden server content, unsupported claims, broken navigation,
// discovery of private routes, and accidental request-host metadata fallback.
for (const path of ['/', '/about']) {
  test(`${path} explains attendance with JavaScript disabled`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Smart Attendance');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Attendance features' })).toBeVisible();
    await expect(page.locator('body')).toContainText('frozen roster');
    await page.getByLabel('Open navigation').click();
    await expect(page.locator('details').getByRole('link', { name: 'About', exact: true })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/Vidhya|ERP|98%|2,?000\+|Countries|prevent proxies|study roadmaps/i);
    await page.setViewportSize({ width: 320, height: 844 });
    const geometry = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width);
    expect((await page.getByRole('link', { name: 'Sign in', exact: true }).first().boundingBox())!.height).toBeLessThan(48);
    await page.setViewportSize({ width: 390, height: 844 });
    if (process.env.PUBLIC_QA_ARTIFACTS === 'true') {
      const name = path === '/' ? 'home' : 'about';
      await page.getByLabel('Open navigation').click();
      await page.screenshot({ path: `/tmp/public-${name}-390.png`, fullPage: true });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.screenshot({ path: `/tmp/public-${name}-1280.png`, fullPage: true });
    }
    await context.close();
  });
}

test('all public navigation links and fragments resolve, including the mobile menu', async ({ page, request }) => {
  for (const path of ['/', '/about']) {
    await page.goto(path);
    await page.getByLabel('Open navigation').click();
    const links = await page.locator('a[href]').evaluateAll(nodes => nodes.map(node => node.getAttribute('href')!));
    for (const href of new Set(links)) {
      expect(href).not.toBe('#');
      const url = new URL(href, `http://127.0.0.1:3100${path}`);
      if (url.origin !== 'http://127.0.0.1:3100') continue;
      const response = await request.get(url.pathname);
      expect(response.status(), href).toBe(200);
      if (url.hash) {
        await page.goto(url.pathname + url.hash);
        await expect(page.locator(`[id="${decodeURIComponent(url.hash.slice(1))}"]`), href).toBeVisible();
      }
    }
  }
});

test('public FAQ structured data only repeats visible answers', async ({ page }) => {
  await page.goto('/');
  const schema = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
  expect(schema['@type']).toBe('FAQPage');
  expect(schema.mainEntity.length).toBeGreaterThan(2);
  for (const item of schema.mainEntity) {
    await expect(page.getByRole('heading', { name: item.name, exact: true })).toBeVisible();
    await expect(page.getByText(item.acceptedAnswer.text, { exact: true })).toBeVisible();
  }
  expect(JSON.stringify(schema)).not.toMatch(/email|studentId|aggregateRating|price|address|telephone/);
  await page.goto('/auth/login');
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
});

test('public metadata and discovery use only the configured origin', async ({ page, request }) => {
  const origin = process.env.SITE_ORIGIN;
  for (const path of ['/', '/about']) {
    await page.goto(path);
    await expect(page).toHaveTitle(/Smart Attendance/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /attendance/i);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    if (origin) {
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', origin + path);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', origin + '/social-preview');
      await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
      await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
      await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', /Smart Attendance: rotating QR attendance/);
      await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', origin + '/social-preview');
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    }
    else {
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
      await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
      await expect(page.locator('meta[property^="og:image"], meta[name^="twitter:image"]')).toHaveCount(0);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary');
    }
  }
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  expect(locations).toEqual(origin ? [origin + '/', origin + '/about'] : []);
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  const rules = await robots.text();
  expect(rules).toContain('User-Agent: *');
  expect(rules).toContain('Disallow: /api/');
  if (origin) expect(rules).toContain(`Sitemap: ${origin}/sitemap.xml`);
  else expect(rules).not.toMatch(/Sitemap:|Host:|localhost|127\.0\.0\.1/);
});

test('auth, account, student, teacher and API responses opt out of indexing', async ({ browser, request }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  for (const path of ['/auth/login', '/auth/register', '/account/sessions', '/student/dashboard', '/teacher/dashboard']) {
    const response = await page.goto(path);
    expect(response?.headers()['x-robots-tag'], path).toBe('noindex, nofollow');
    expect(response?.headers()['cache-control'], path).toContain('no-store');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator('meta[property^="og:image"], meta[name^="twitter:image"]')).toHaveCount(0);
  }
  const api = await request.get('/api/auth/profile');
  expect(api.headers()['x-robots-tag']).toBe('noindex, nofollow');
  await context.close();
});

test('the public social preview is a fixed PNG independent of request input', async ({ request }) => {
  const response = await request.get('/social-preview', { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/png');
  expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
  if (process.env.PLAYWRIGHT_SERVER_MODE === 'production') {
    expect(response.headers()['cache-control']).toContain('max-age=86400');
    expect(response.headers()['cache-control']).not.toContain('immutable');
  }
  const png = await response.body();
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.subarray(12, 16).toString()).toBe('IHDR');
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
  const changed = await request.get('/social-preview?name=Private%20Student&token=synthetic-token', {
    maxRedirects: 0,
    headers: { host: 'other.example.edu', 'x-forwarded-host': 'private.example.edu', 'x-forwarded-proto': 'http' },
  });
  expect(changed.status()).toBe(200);
  expect(await changed.body()).toEqual(png);
  if (process.env.PUBLIC_QA_ARTIFACTS === 'true') await writeFile('/tmp/smart-ams-social-preview.png', png);
});

test('mobile anchor selection leaves its heading unoccluded with and without JavaScript', async ({ browser }) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    for (const [link, heading] of [['Features', 'Attendance features'], ['How it works', 'How Smart Attendance works']]) {
      await page.goto('/');
      await page.getByLabel('Open navigation').click();
      await page.locator('details').getByRole('link', { name: link, exact: true }).click();
      await expect.poll(() => page.getByRole('heading', { name: heading, exact: true }).evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const x = bounds.left + bounds.width / 2, y = bounds.top + bounds.height / 2;
        return {
          withinViewport: bounds.top >= 0 && bounds.bottom <= window.innerHeight,
          coveredByHeader: document.elementsFromPoint(x, y).some(node => node.closest('header')),
        };
      }), { message: `${link} must remain readable after mobile navigation (JavaScript ${javaScriptEnabled})` })
        .toEqual({ withinViewport: true, coveredByHeader: false });
      if (javaScriptEnabled) await expect(page.locator('details')).not.toHaveAttribute('open', '');
    }
    if (process.env.PUBLIC_QA_ARTIFACTS === 'true') await page.screenshot({ path: `/tmp/public-mobile-anchor-${javaScriptEnabled}.png` });
    await context.close();
  }
});
