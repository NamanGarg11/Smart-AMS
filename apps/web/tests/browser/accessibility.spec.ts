import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const student = { id: 'a11y-student', name: 'Synthetic Student', role: 'student', email: 'student@example.com',
  employeeId: 'S001', department: 'Science', class: 'BSc', section: 'A' };
const lectureId = 'a11y-lecture';
const sessionId = '11111111-1111-4111-8111-111111111111';

async function audit(page: Page, state: string) {
  await expect(page.locator('#main-content'), `${state}: unique skip destination`).toHaveCount(1);
  await expect(page.locator('#main-content'), `${state}: visible content destination`).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const artifact = test.info().outputPath(`${state}-axe.json`);
  await writeFile(artifact, JSON.stringify(result, null, 2));
  await test.info().attach(`${state}-axe`, { path: artifact, contentType: 'application/json' });
  expect(result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => ({ target: node.target, failureSummary: node.failureSummary })) })), state).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${state}: mobile reflow`).toBe(true);
  const viewport = page.viewportSize();
  if (viewport && viewport.width !== 320) {
    await page.setViewportSize({ width: 320, height: viewport.height });
    try {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${state}: 320px reflow`).toBe(true);
    } finally { await page.setViewportSize(viewport); }
  }
}

async function profile(page: Page, role = 'student') {
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: {
    user: { ...student, role }, csrfToken: 'C'.repeat(43),
  } } }));
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43) } } }));
}

for (const path of ['/', '/about']) test(`${path} supports accessible mobile navigation and reduced motion`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(path);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('nav'))), 'skip link bypasses navigation').toBe(false);
  await audit(page, 'public');
  await page.getByLabel('Open navigation').focus();
  await page.keyboard.press('Enter');
  await audit(page, 'navigation-open');
  await page.locator('details').getByRole('link', { name: 'About', exact: true }).focus();
  await expect(page.locator('details').getByRole('link', { name: 'About', exact: true })).toBeFocused();
  expect(await page.evaluate(() => [...document.getAnimations()].every(animation => animation.playState !== 'running'))).toBe(true);
});

test('login, authentication errors and registration have accessible fields', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && /hydrat|server.render|didn't match/i.test(message.text())) errors.push(message.text()); });
  await page.route('**/api/auth/profile', route => route.fulfill({ status: 401, json: { message: 'Sign in required' } }));
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43) } } }));
  await page.route('**/api/auth/login', route => route.fulfill({ status: 401, json: { message: 'Email or password is incorrect' } }));
  await page.goto('/auth/login');
  await audit(page, 'login');
  await page.setViewportSize({ width: 1280, height: 900 });
  await audit(page, 'login-desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('Email Address', { exact: true }).fill(student.email);
  await page.getByLabel('Password', { exact: true }).fill('SyntheticPassword1');
  await page.getByRole('button', { name: 'Show password' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Email or password is incorrect' })).toBeVisible();
  await audit(page, 'login-error');
  await page.goto('/auth/register');
  await audit(page, 'registration');
  await page.setViewportSize({ width: 1280, height: 900 });
  await audit(page, 'registration-desktop');
  expect(errors).toEqual([]);
});

test('student dashboard and scanner recovery retain names, contrast and keyboard focus', async ({ page }) => {
  await profile(page);
  await page.route('**/api/lectures/student*', route => route.fulfill({ json: { success: true, data: { lectures: [], pagination: { current: 1, pages: 0, total: 0 } } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    attendance: [], statistics: { totalClasses: 0, attendedClasses: 0, absentClasses: 0, attendancePercentage: 0 },
    coverage: { hasUnknownHistory: false }, pagination: { current: 1, pages: 0, total: 0 },
  } } }));
  await page.goto('/student/dashboard');
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).toBeVisible();
  await expect(page.getByText('No attendance records yet.', { exact: false })).toBeVisible();
  await audit(page, 'student-dashboard');
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, writable: true, value: async () => {
      throw new DOMException('Synthetic camera denial', 'NotAllowedError');
    } });
  });
  await page.goto('/student/scan');
  await expect(page.getByRole('button', { name: 'Start Scanner' })).toBeVisible();
  await audit(page, 'scanner');
  await page.getByRole('button', { name: 'Start Scanner' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Camera access failed' })).toBeVisible();
  await page.getByLabel('Paste QR Code Data:').focus();
  await expect(page.getByLabel('Paste QR Code Data:')).toBeFocused();
  await audit(page, 'scanner-denied');
});

test('teacher lectures and QR display remain accessible through a status outage', async ({ page }) => {
  await profile(page, 'teacher');
  await page.route('**/api/lectures', route => route.fulfill({ status: 503, json: { message: 'Synthetic create outage' } }));
  await page.goto('/teacher/create-lecture');
  await expect(page.getByRole('heading', { name: 'Create New Lecture' })).toBeVisible();
  await audit(page, 'lecture-create');
  for (const [label, value] of [['Lecture Number', 'A11Y01'], ['Subject', 'Physics'], ['Lecture Name', 'Synthetic Physics'], ['Year', 'BSc'], ['Section', 'A']]) {
    await page.getByLabel(label).fill(value);
  }
  await page.getByLabel('Start Time').fill('09:00');
  await page.getByLabel('End Time').fill('10:00');
  await page.getByRole('button', { name: 'Create Lecture', exact: true }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('Synthetic create outage');
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Synthetic create outage' })).toHaveCSS('opacity', '1');
  await audit(page, 'lecture-create-error');
  const lecture = { _id: lectureId, lectureNumber: '1', lectureName: 'Synthetic Physics', subject: 'Physics', class: 'BSc', section: 'A',
    date: '2026-11-28T00:00:00Z', startTime: '09:00', endTime: '10:00', status: 'active', qrSessionActive: true,
    activeQrSessionId: sessionId, qrSessionEndTime: new Date(Date.now() + 60000).toISOString(), presentStudents: 1,
    lateStudents: 0, attendedStudents: 1, totalStudents: 1, attendancePercentage: 100, rosterCoverage: 'frozen' };
  await page.route('**/api/lectures?*', route => route.fulfill({ json: { success: true, data: {
    lectures: [lecture], pagination: { current: 1, pages: 1, total: 1 }, summary: { totalLectures: 1, activeSessions: 1 },
  } } }));
  await page.route('**/api/attendance/report*', route => route.fulfill({ json: { success: true, data: {
    summary: { totalLectures: 1, coveredLectures: 1, totalOpportunities: 1, attended: 1, averageAttendance: 100 },
    coverage: { unknownRosterLectures: 0 }, report: [], pagination: { current: 1, pages: 1, total: 1 },
  } } }));
  await page.goto('/teacher/lectures');
  await expect(page.getByText('Synthetic Physics', { exact: true })).toBeVisible();
  await audit(page, 'teacher-lectures');
  let fail = true;
  await page.route(`**/api/qr/status/${sessionId}`, route => fail
    ? route.fulfill({ status: 503, json: { message: 'Synthetic status outage' } })
    : route.fulfill({ json: { success: true, data: { sessionId, isActive: true, endTime: new Date(Date.now() + 60000).toISOString(),
      tokenGeneratedAt: new Date().toISOString(), qrCodeDataURL: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XcRkAAAAASUVORK5CYII=' } } }));
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByRole('alert').filter({ hasText: 'Synthetic status outage' })).toBeVisible();
  await audit(page, 'qr-error');
  fail = false;
  await page.getByRole('button', { name: 'Retry session' }).click();
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
  await audit(page, 'qr-display');
});

test('attendance correction review and error preserve an accessible editing journey', async ({ page }) => {
  await profile(page, 'teacher');
  await page.route(`**/api/lectures/${lectureId}`, route => route.fulfill({ json: { success: true, data: { lecture: {
    _id: lectureId, lectureName: 'Synthetic Physics', status: 'completed', date: '2026-11-28T00:00:00Z',
  } } } }));
  await page.route(`**/api/attendance/lecture/${lectureId}`, route => route.fulfill({ json: { success: true, data: {
    lecture: { id: lectureId, lectureName: 'Synthetic Physics', subject: 'Physics', class: 'BSc', section: 'A', date: '2026-11-28T00:00:00Z', startTime: '09:00', endTime: '10:00' },
    attendance: [{ student, status: 'absent', revision: null, markedAt: null, markedBy: null, lastCorrectedAt: null }],
    statistics: { totalStudents: 1, presentCount: 0, absentCount: 1, lateCount: 0, attendancePercentage: 0 },
    features: { attendanceOverridesEnabled: true }, coverage: { roster: 'frozen', boundaryReviewCount: 0 },
  } } }));
  await page.route('**/override', route => route.fulfill({ status: 409, json: { message: 'Attendance changed. Reload before saving' } }));
  await page.goto(`/teacher/attendance/${lectureId}`);
  const edit = page.getByRole('button', { name: 'Edit attendance for Synthetic Student' });
  await edit.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Update attendance: Synthetic Student' })).toBeFocused();
  await audit(page, 'attendance-editor');
  await page.getByLabel('New attendance status').selectOption('present');
  await page.getByLabel('Reason for this change').fill('Teacher verified attendance without a phone.');
  await page.getByRole('button', { name: 'Review change' }).click();
  await audit(page, 'attendance-review');
  await page.getByRole('button', { name: 'Confirm and save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Attendance changed' })).toBeVisible();
  await audit(page, 'attendance-conflict');
});

test('session management confirmation and failed revocation remain accessible', async ({ page }) => {
  await profile(page);
  let authorityUnavailable = true;
  await page.route('**/api/auth/profile', route => authorityUnavailable
    ? route.fulfill({ status: 503, json: { message: 'Synthetic session authority outage' } })
    : route.fulfill({ json: { success: true, data: { user: student, csrfToken: 'C'.repeat(43) } } }));
  await page.route('**/api/auth/sessions*', route => route.fulfill({ json: { success: true, data: {
    sessions: [{ id: 'synthetic-current', current: true, createdAt: '2026-11-28T09:00:00Z', lastSeenAt: '2026-11-28T10:00:00Z' }],
    pagination: { current: 1, pages: 1, total: 1 },
  } } }));
  await page.route('**/api/auth/logout-all', route => route.fulfill({ status: 503, json: { message: 'Synthetic sign-out outage' } }));
  await page.goto('/account/sessions');
  await expect(page.getByRole('alert').filter({ hasText: 'Synthetic session authority outage' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await audit(page, 'session-authority-error');
  authorityUnavailable = false;
  await page.getByRole('button', { name: 'Retry session', exact: true }).click();
  await expect(page.getByText('This session', { exact: true })).toBeVisible();
  await audit(page, 'sessions');
  await page.getByRole('button', { name: 'Sign out everywhere', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Confirm sign out everywhere' })).toBeVisible();
  await audit(page, 'sessions-confirmation');
  await page.getByRole('button', { name: 'Confirm sign out everywhere' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Synthetic sign-out outage' })).toBeVisible();
  await audit(page, 'sessions-error');
});

test('browser security policy protects pages without blocking hydration or scanner entry', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && /hydrat|server.render|didn't match/i.test(message.text())) errors.push(message.text()); });
  for (const path of ['/', '/about', '/auth/login', '/auth/register', '/student/scan', '/account/sessions', '/api/auth/profile', '/social-preview']) {
    const response = await request.get(path);
    const headers = response.headers();
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy'], path).toContain("object-src 'none'");
    expect(headers['content-security-policy'], path).toContain("base-uri 'self'");
    expect(headers['permissions-policy'], path).toBe('camera=(self), microphone=(), geolocation=()');
    expect(headers['strict-transport-security'], 'loopback HTTP must not receive HSTS').toBeUndefined();
  }
  await profile(page);
  await page.goto('/student/scan');
  await page.getByLabel('Paste QR Code Data:').fill('invalid-synthetic-code');
  await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid QR code format' })).toBeVisible();
  expect(errors).toEqual([]);
});
