import { test, expect, Page } from '@playwright/test';
import QRCode from 'qrcode';
import { ZXING_WASM_VERSION, ZXING_WASM_SHA256 } from 'barcode-detector';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const payload = JSON.stringify({ sessionId: 'synthetic-session', lectureId: 'synthetic-lecture', token: 'synthetic-token' });

async function signIn(page: Page) {
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43) } } }));
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43), user: {
    id: 'student-fixture', role: 'student', name: 'Synthetic Student', email: 'student@example.com',
    employeeId: 'S001', class: 'BSc', section: 'A', department: 'Science',
  } } } }));
  await page.route('**/api/lectures/student*', route => route.fulfill({ json: { success: true, data: { lectures: [], pagination: { current: 1, pages: 0, total: 0 } } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    attendance: [], statistics: { totalClasses: 0, presentClasses: 0, lateClasses: 0, attendedClasses: 0,
      absentClasses: 0, attendancePercentage: 0 }, coverage: { hasUnknownHistory: false },
    pagination: { current: 1, pages: 1, total: 0 },
  } } }));
}

async function camera(page: Page) {
  const image = await QRCode.toDataURL(payload, { width: 400, margin: 4 });
  // The detector bundles 2.1.2 glue; the installed transitive WASM may differ.
  const directory = join(tmpdir(), 'sih-zxing-wasm');
  const file = join(directory, `${ZXING_WASM_VERSION}-${ZXING_WASM_SHA256}.wasm`);
  let binary = await readFile(file).catch(() => Buffer.alloc(0));
  const digest = (value: Buffer) => createHash('sha256').update(value).digest('hex');
  if (digest(binary) !== ZXING_WASM_SHA256) {
    const response = await page.request.get(`https://fastly.jsdelivr.net/npm/zxing-wasm@${ZXING_WASM_VERSION}/dist/reader/zxing_reader.wasm`, { timeout: 15000 });
    expect(response.ok()).toBe(true);
    binary = await response.body();
    expect(digest(binary)).toBe(ZXING_WASM_SHA256);
    await mkdir(directory, { recursive: true });
    await writeFile(file, binary);
  }
  await page.route('**/zxing_reader.wasm', route => route.fulfill({
    body: binary, contentType: 'application/wasm',
  }));
  await page.addInitScript(image => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, writable: true, value: async () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 400;
      const qr = new Image();
      qr.src = image;
      await qr.decode();
      canvas.getContext('2d')!.drawImage(qr, 0, 0);
      return canvas.captureStream(10);
    } });
  }, image);
}

async function delayDecoding(page: Page) {
  await page.evaluate(payload => {
    const bridge = window as typeof window & {
      BarcodeDetector: { prototype: { detect: () => Promise<unknown[]> } };
      decoderStarted?: boolean; releaseDecode?: () => void;
    };
    const pending = new Promise<void>(resolve => { bridge.releaseDecode = resolve; });
    let calls = 0;
    bridge.BarcodeDetector.prototype.detect = async () => {
      if (++calls > 1) return [];
      bridge.decoderStarted = true;
      await pending;
      return [{ rawValue: payload, format: 'qr_code', boundingBox: new DOMRectReadOnly(0, 0, 400, 400),
        cornerPoints: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }] }];
    };
  }, payload);
}

test('manual entry shares confirmation and dashboard navigation with camera scans', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/attendance/mark', route => {
    expect(route.request().postDataJSON()).toEqual({ qrData: payload });
    return route.fulfill({ json: { success: true, data: { lecture: { lectureName: 'Physics' } } } });
  });
  await page.goto('/student/scan');
  await page.getByPlaceholder('Paste the QR code data here...').fill(payload);
  await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Attendance confirmed for Physics' })).toBeVisible();
  await page.screenshot({ path: '/tmp/sih-scanner-confirmation-mobile.png', fullPage: true });
  await expect(page).toHaveURL(/\/student\/dashboard$/);
});

test('invalid manual payloads are rejected locally without a marking request', async ({ page }) => {
  await signIn(page);
  let marks = 0;
  await page.route('**/api/attendance/mark', route => { marks++; return route.fulfill({ json: { success: true } }); });
  await page.goto('/student/scan');
  for (const value of ['not-json', 'null', '[]', '{"sessionId":true,"lectureId":{},"token":3}']) {
    await page.getByPlaceholder('Paste the QR code data here...').fill(value);
    await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: /Invalid QR code|missing required/ })).toBeVisible();
  }
  expect(marks).toBe(0);
});

test('two same-frame form submissions send only one request', async ({ page }) => {
  await signIn(page);
  let marks = 0;
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/attendance/mark', async route => {
    marks++;
    await pending;
    await route.fulfill({ json: { success: true, data: { lecture: { lectureName: 'Physics' } } } }).catch(() => {});
  });
  try {
    await page.goto('/student/scan');
    await page.getByPlaceholder('Paste the QR code data here...').fill(payload);
    await page.locator('form').evaluate(form => {
      (form as HTMLFormElement).requestSubmit();
      (form as HTMLFormElement).requestSubmit();
    });
    await expect.poll(() => marks).toBe(1);
    await expect(page.getByRole('button', { name: 'Start Scanner' })).toBeDisabled();
    await expect(page.getByRole('button', { name: /Mark Attendance|Submitting attendance/ })).toBeDisabled();
  } finally { release(); }
});

test('manual failure preserves input and supports an explicit retry without automatic replay', async ({ page }) => {
  await signIn(page);
  let marks = 0;
  await page.route('**/api/attendance/mark', route => ++marks === 1
    ? route.fulfill({ status: 503, json: { message: 'Temporary attendance outage' } })
    : route.fulfill({ json: { success: true, data: { lecture: { lectureName: 'Physics' } } } }));
  await page.goto('/student/scan');
  const input = page.getByPlaceholder('Paste the QR code data here...');
  await input.fill(payload);
  await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Temporary attendance outage' })).toBeVisible();
  await expect(input).toHaveValue(payload);
  expect(marks).toBe(1);
  await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Attendance confirmed for Physics' })).toBeVisible();
  expect(marks).toBe(2);
});

test('camera denial shows a visible manual and teacher-assisted recovery path', async ({ page }) => {
  await signIn(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, writable: true, value: async () => {
      throw new DOMException('Synthetic camera denial', 'NotAllowedError');
    } });
  });
  await page.goto('/student/scan');
  await page.getByRole('button', { name: 'Start Scanner' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /Camera access failed/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Scanner' })).toBeEnabled();
  await expect(page.locator('#manual-qr-help')).toContainText('ask your teacher to mark attendance');
  await expect(page.getByLabel('Paste QR Code Data:')).toBeEditable();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/sih-scanner-camera-denied-mobile.png', fullPage: true });
});

test('decoded synthetic camera frames share the pending guard with manual entry', async ({ page }) => {
  await signIn(page);
  await camera(page);
  let marks = 0;
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/attendance/mark', async route => {
    expect(route.request().postDataJSON()).toEqual({ qrData: payload });
    marks++;
    await pending;
    await route.fulfill({ json: { success: true, data: { lecture: { lectureName: 'Physics' } } } }).catch(() => {});
  });
  try {
    await page.goto('/student/scan');
    await page.getByPlaceholder('Paste the QR code data here...').fill(payload);
    await page.getByRole('button', { name: 'Start Scanner' }).click();
    await expect.poll(() => marks).toBe(1);
    await expect(page.getByRole('button', { name: /Mark Attendance|Submitting attendance/ })).toBeDisabled();
    release();
    await expect(page.getByRole('status').filter({ hasText: 'Attendance confirmed for Physics' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start Scanner' })).toBeDisabled();
    expect(marks).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('lastScanTime'))).toBeNull();
  } finally { release(); }
});

for (const action of ['stop', 'navigate', 'restart']) {
  test(`a delayed decoder cannot mark attendance after ${action}`, async ({ page }) => {
    await signIn(page);
    await camera(page);
    let marks = 0;
    await page.route('**/api/attendance/mark', route => {
      marks++;
      return route.fulfill({ json: { success: true, data: { lecture: { lectureName: 'Physics' } } } });
    });
    await page.goto('/student/scan');
    await expect(page.getByRole('button', { name: 'Start Scanner' })).toBeVisible();
    await delayDecoding(page);
    await page.getByRole('button', { name: 'Start Scanner' }).click();
    await expect.poll(() => page.evaluate(() => (window as typeof window & { decoderStarted?: boolean }).decoderStarted)).toBe(true);
    if (action !== 'navigate') {
      await page.getByRole('button', { name: 'Stop Scanner' }).click();
      if (action === 'restart') {
        await page.getByRole('button', { name: 'Start Scanner' }).click();
        await expect(page.getByRole('button', { name: 'Stop Scanner' })).toBeVisible();
      }
    }
    else {
      await page.getByRole('link', { name: 'Back to Dashboard' }).click();
      await expect(page).toHaveURL(/\/student\/dashboard$/);
    }
    await page.evaluate(async () => {
      (window as typeof window & { releaseDecode?: () => void }).releaseDecode?.();
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    expect(marks).toBe(0);
    if (action === 'stop') await expect(page.getByRole('button', { name: 'Start Scanner' })).toBeEnabled();
    if (action === 'restart') await expect(page.getByRole('button', { name: 'Stop Scanner' })).toBeEnabled();
  });
}

test('an uncertain response permits an explicit replay and shows the recorded teacher correction', async ({ page }) => {
  await signIn(page);
  let marks = 0;
  await page.route('**/api/attendance/mark', route => ++marks === 1 ? route.abort('failed') : route.fulfill({ json: { success: true, alreadyMarked: true,
    data: { lecture: { lectureName: 'Physics' }, attendance: { status: 'absent' } },
  } }));
  await page.goto('/student/scan');
  await page.getByLabel('Paste QR Code Data:').fill(payload);
  await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Check your attendance history before retrying' })).toBeVisible();
  await expect(page.getByLabel('Paste QR Code Data:')).toHaveValue(payload);
  expect(marks).toBe(1);
  await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recorded status: absent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark Attendance', exact: true })).toBeDisabled();
  expect(marks).toBe(2);
});

test('navigation cancels a pending submission and prevents a later confirmation redirect', async ({ page }) => {
  await signIn(page);
  let marks = 0;
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/attendance/mark', async route => {
    marks++;
    await pending;
    await route.fulfill({ json: { success: true, data: { lecture: { lectureName: 'Physics' } } } }).catch(() => {});
  });
  try {
    await page.clock.install();
    await page.goto('/student/scan');
    await page.getByLabel('Paste QR Code Data:').fill(payload);
    await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
    await expect.poll(() => marks).toBe(1);
    const cancelled = page.waitForEvent('requestfailed', request => request.url().endsWith('/api/attendance/mark'));
    await page.getByRole('link', { name: 'Back to Dashboard' }).click();
    await expect(page).toHaveURL(/\/student\/dashboard$/);
    release();
    await cancelled;
    await page.getByRole('link', { name: 'Attendance History', exact: true }).click();
    await expect(page).toHaveURL(/\/student\/history$/);
    await page.clock.runFor(4000);
    await expect(page).toHaveURL(/\/student\/history$/);
    expect(marks).toBe(1);
  } finally { release(); }
});
