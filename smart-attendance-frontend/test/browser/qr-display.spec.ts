import { test, expect, Page } from '@playwright/test';

const sessionId = '11111111-1111-4111-8111-111111111111';
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XcRkAAAAASUVORK5CYII=';

async function display(page: Page, { active = true, duration = 60000 } = {}) {
  const data = { sessionId, qrCodeDataURL: image, endTime: new Date(Date.now() + duration).toISOString(),
    tokenGeneratedAt: new Date().toISOString(), isActive: active };
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: {
    id: 'teacher-fixture', role: 'teacher', name: 'Synthetic Teacher', email: 'teacher@example.com',
  } } } }));
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43) } } }));
  await page.route(`**/api/qr/status/${sessionId}`, route => route.fulfill({ json: { success: true, data } }));
  return data;
}

test('an inactive session never displays a scannable image after reload', async ({ page }) => {
  await display(page, { active: false });
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByText('This QR session has ended')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stop Session' })).toHaveCount(0);
});

test('refreshes preserve the original expiry when a compatible response omits it', async ({ page }) => {
  const data = await display(page, { duration: 14000 });
  await page.route(`**/api/qr/refresh/${sessionId}`, route => route.fulfill({ json: {
    success: true, data: { qrCodeDataURL: `${image}#refreshed`, tokenGeneratedAt: new Date().toISOString() },
  } }));
  await page.clock.install();
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
  const refreshed = page.waitForResponse(response => response.url().endsWith(`/api/qr/refresh/${sessionId}`));
  await page.clock.runFor(6500);
  await refreshed;
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toHaveAttribute('src', `${image}#refreshed`);
  await page.clock.setSystemTime(new Date(new Date(data.endTime).getTime() + 1));
  await page.clock.runFor(1000);
  await expect(page.getByText('This QR session has ended')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toHaveCount(0);
});

test('slow refreshes are serialized and cannot restore a stopped session', async ({ page }) => {
  const data = await display(page);
  let refreshes = 0;
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/qr/refresh/${sessionId}`, async route => {
    refreshes++;
    await pending;
    await route.fulfill({ json: { success: true, data } }).catch(() => {});
  });
  let stops = 0;
  await page.route(`**/api/qr/stop/${sessionId}`, route => {
    stops++;
    return route.fulfill({ json: { success: true } });
  });
  await page.clock.install();
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
  await page.clock.runFor(6500);
  await expect.poll(() => refreshes).toBe(1);
  await page.clock.runFor(13000);
  expect(refreshes).toBe(1);
  await page.getByRole('button', { name: 'Stop Session' }).click();
  await expect(page.getByText('This QR session has ended')).toBeVisible();
  release();
  await page.clock.runFor(7000);
  expect(stops).toBe(1);
  expect(refreshes).toBe(1);
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toHaveCount(0);
});

test('refresh outage exposes a retry and hides an expired token until recovery', async ({ page }) => {
  await display(page);
  let fail = true;
  let recoveredAt = '';
  await page.route(`**/api/qr/refresh/${sessionId}`, route => fail
    ? route.fulfill({ status: 503, json: { message: 'Temporary QR outage' } })
    : route.fulfill({ json: { success: true, data: { qrCodeDataURL: image,
      tokenGeneratedAt: recoveredAt } } }));
  await page.clock.install();
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
  await page.clock.runFor(6500);
  const alert = page.getByRole('alert').filter({ hasText: 'Temporary QR outage' });
  await expect(alert).toBeVisible();
  await page.clock.runFor(6500);
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toHaveCount(0);
  fail = false;
  recoveredAt = await page.evaluate(() => new Date().toISOString());
  await page.getByRole('button', { name: 'Retry QR refresh' }).click();
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('a failed Stop stays retryable until the server confirms it', async ({ page }) => {
  await display(page);
  let stops = 0;
  await page.route(`**/api/qr/refresh/${sessionId}`, route => route.fulfill({ json: { success: true, data: {} } }));
  await page.route(`**/api/qr/stop/${sessionId}`, route => ++stops === 1
    ? route.fulfill({ status: 503, json: { message: 'Stop could not be confirmed' } })
    : route.fulfill({ json: { success: true } }));
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await page.getByRole('button', { name: 'Stop Session' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Stop could not be confirmed' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop Session' })).toBeEnabled();
  await page.getByRole('button', { name: 'Stop Session' }).click();
  await expect(page.getByText('This QR session has ended')).toBeVisible();
  expect(stops).toBe(2);
});

test('an initial status outage can be retried without reloading the page', async ({ page }) => {
  const data = await display(page);
  let attempts = 0;
  await page.route(`**/api/qr/status/${sessionId}`, route => ++attempts === 1
    ? route.fulfill({ status: 503, json: { message: 'Temporary status outage' } })
    : route.fulfill({ json: { success: true, data } }));
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByRole('alert').filter({ hasText: 'Temporary status outage' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry session' }).click();
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
  expect(attempts).toBe(2);
});

test('a refresh denied by the server removes the private QR image', async ({ page }) => {
  await display(page);
  await page.route(`**/api/qr/refresh/${sessionId}`, route => route.fulfill({
    status: 403, json: { message: 'Session access is no longer allowed' },
  }));
  await page.clock.install();
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
  await page.clock.runFor(6500);
  await expect(page.getByRole('alert').filter({ hasText: 'Session access is no longer allowed' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toHaveCount(0);
});
