import { test, expect, Page } from '@playwright/test';

test.use({ timezoneId: 'America/New_York' });
const csrfToken = 'F'.repeat(43);
const student = { id: 'forms-student', role: 'student', name: 'Synthetic Student', email: 'student@example.com',
  employeeId: 'S001', department: 'Science', class: 'BSc', section: 'A' };
const teacher = { ...student, id: 'forms-teacher', role: 'teacher', name: 'Synthetic Teacher' };
async function session(page: Page, user: typeof student | null) {
  await page.route('**/api/auth/profile', route => route.fulfill(user ? { json: { success: true, data: { user, csrfToken } } } :
    { status: 401, json: { message: 'Sign in is required' } }));
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken } } }));
  await page.route('**/api/lectures?*', route => route.fulfill({ json: { success: true, data: {
    lectures: [], summary: { totalLectures: 0, activeSessions: 0 }, pagination: { current: 1, pages: 0, total: 0 },
  } } }));
  await page.route('**/api/attendance/report*', route => route.fulfill({ json: { success: true, data: {
    summary: { totalLectures: 0, coveredLectures: 0, totalOpportunities: 0, attended: 0, averageAttendance: null },
    coverage: { unknownRosterLectures: 0 }, report: [], pagination: { current: 1, pages: 0, total: 0 },
  } } }));
  await page.route('**/api/lectures/student*', route => route.fulfill({ json: { success: true, data: { lectures: [], pagination: { current: 1, pages: 0, total: 0 } } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    attendance: [], statistics: { totalClasses: 0, attendedClasses: 0, absentClasses: 0, attendancePercentage: 0 },
    coverage: { hasUnknownHistory: false }, pagination: { current: 1, pages: 0, total: 0 },
  } } }));
}
async function lectureForm(page: Page) {
  for (const [label, value] of [['Lecture Number', 'L001'], ['Subject', 'Physics'], ['Lecture Name', 'Synthetic Mechanics'],
    ['Year', 'BSc'], ['Section', 'A'], ['Start Time', '09:00'], ['End Time', '10:00']]) await page.getByLabel(label).fill(value);
}
async function registrationForm(page: Page) {
  for (const [label, value] of [['Full Name', student.name], ['Email', student.email], ['Student ID', student.employeeId],
    ['Department', student.department], ['Class', student.class], ['Section', student.section],
    ['Password', 'SyntheticPassword1'], ['Confirm Password', 'SyntheticPassword1']]) await page.getByLabel(label, { exact: true }).fill(value);
}

test('lecture uses India calendar and labelled keyboard submission preserves uncertain errors until explicit retry', async ({ page }) => {
  await session(page, teacher);
  await page.clock.setFixedTime(new Date('2026-11-30T19:00:00Z'));
  let posts = 0;
  await page.route('**/api/lectures', route => {
    posts++;
    expect(route.request().headers()['x-csrf-token']).toBe(csrfToken);
    expect(route.request().postDataJSON().date).toBe('2026-12-01');
    return route.fulfill(posts === 1 ? { status: 503, json: { message: 'Synthetic create outage' } } : { json: { success: true, data: { lecture: { id: 'created-lecture' } } } });
  });
  await page.goto('/teacher/create-lecture');
  await expect(page.getByRole('heading', { level: 1, name: 'Create New Lecture' })).toBeVisible();
  await expect(page.getByLabel(/^Date\s*\*?$/)).toHaveValue('2026-12-01');
  await lectureForm(page);
  await page.getByLabel('Lecture Number').press('Enter');
  const error = page.locator('form').getByRole('alert').filter({ hasText: 'Synthetic create outage' });
  await expect(error).toContainText(/review|check/i);
  await expect(error).toContainText(/retry/i);
  await expect(page.getByLabel('Lecture Name')).toHaveValue('Synthetic Mechanics');
  expect(posts).toBe(1);
  await page.getByRole('button', { name: 'Create Lecture', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/lectures$/);
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Lecture created successfully' })).toBeVisible();
  expect(posts).toBe(2);
});

test('lecture rejects overnight times and duplicate synchronous submissions share one busy request', async ({ page }) => {
  await session(page, teacher);
  let posts = 0, release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/lectures', async route => { posts++; await pending; await route.fulfill({ status: 503, json: { message: 'Synthetic pending outage' } }); });
  await page.goto('/teacher/create-lecture');
  await lectureForm(page);
  await page.getByLabel('End Time').fill('08:00');
  await page.getByRole('button', { name: 'Create Lecture', exact: true }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('End time must be later');
  expect(posts).toBe(0);
  await page.getByLabel('End Time').fill('10:00');
  await page.locator('form').evaluate(form => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await expect.poll(() => posts).toBe(1);
  await expect(page.getByRole('status').filter({ hasText: 'Creating' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Creating/ })).toBeDisabled();
  release();
  await expect(page.locator('form').getByRole('alert')).toContainText('Synthetic pending outage');
  expect(posts).toBe(1);
});

test('leaving a pending lecture creation aborts the client and suppresses late navigation and notifications', async ({ page }) => {
  await session(page, teacher);
  let release!: () => void, finished!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const completed = new Promise<void>(resolve => { finished = resolve; });
  await page.route('**/api/lectures', async route => {
    try { await pending; await route.fulfill({ json: { success: true, data: { lecture: { id: 'late' } } } }).catch(() => {}); }
    finally { finished(); }
  });
  await page.goto('/teacher/create-lecture'); await lectureForm(page);
  const started = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/lectures'));
  await page.getByRole('button', { name: 'Create Lecture', exact: true }).click(); await started;
  const cancelled = page.waitForEvent('requestfailed', request => request.url().endsWith('/api/lectures'));
  await page.getByRole('link', { name: 'Dashboard', exact: true }).last().click();
  await expect(page).toHaveURL(/\/teacher\/dashboard$/);
  await cancelled;
  release();
  await completed;
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect(page).toHaveURL(/\/teacher\/dashboard$/);
});

test('registration exposes associated mismatch and byte-limit feedback without posting or opening alerts', async ({ page }) => {
  await session(page, null);
  let posts = 0, dialogs = 0;
  page.on('dialog', dialog => { dialogs++; void dialog.dismiss(); });
  await page.route('**/api/auth/register', route => { posts++; return route.fulfill({ status: 503, json: { message: 'Must not post' } }); });
  await page.goto('/auth/register');
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await registrationForm(page);
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('autocomplete', 'username');
  await expect(page.getByRole('option', { name: 'Teacher — institution-managed' })).toBeDisabled();
  await page.getByLabel('Confirm Password', { exact: true }).fill('DifferentPassword1');
  await page.getByLabel('Confirm Password', { exact: true }).press('Enter');
  const error = page.locator('form').getByRole('alert');
  await expect(error).toContainText('Passwords do not match'); await expect(error).toBeFocused();
  await expect(page.getByLabel('Confirm Password', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Confirm Password', { exact: true })).toHaveAccessibleDescription(/Passwords do not match/);
  const oversized = 'Aa1' + 'é'.repeat(35);
  await page.getByLabel('Password', { exact: true }).fill(oversized);
  await page.getByLabel('Confirm Password', { exact: true }).fill(oversized);
  await page.getByLabel('Confirm Password', { exact: true }).press('Enter');
  await expect(error).toContainText('72 UTF-8 bytes');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(oversized);
  expect(posts).toBe(0); expect(dialogs).toBe(0);
});

test('registration retains values on outage, guards busy submissions and routes success with visible Sonner feedback', async ({ page }) => {
  await session(page, null);
  let posts = 0, release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/register', async route => {
    posts++; expect(route.request().postDataJSON().role).toBe('student');
    expect(route.request().headers()['x-csrf-token']).toBe(csrfToken);
    if (posts === 1) { await pending; return route.fulfill({ status: 503, json: { message: 'Synthetic registration outage' } }); }
    return route.fulfill({ json: { success: true, data: { user: student, csrfToken } } });
  });
  await page.goto('/auth/register'); await registrationForm(page);
  await page.locator('form').evaluate(form => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await expect.poll(() => posts).toBe(1);
  await expect(page.getByRole('button', { name: /Creating account/i })).toBeDisabled();
  release();
  await expect(page.getByRole('alert').filter({ hasText: 'Synthetic registration outage' })).toBeVisible();
  await expect(page.getByLabel('Full Name')).toHaveValue(student.name);
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('SyntheticPassword1');
  expect(posts).toBe(1);
  await page.getByLabel('Confirm Password', { exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/student\/dashboard$/);
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Registration successful' })).toBeVisible();
  expect(posts).toBe(2);
});

test('private create form waits for delayed session authority before showing teacher access', async ({ page }) => {
  await session(page, teacher);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/profile', async route => { await pending; await route.fulfill({ json: { success: true, data: { user: teacher, csrfToken } } }); });
  await page.goto('/teacher/create-lecture');
  await expect(page.getByRole('status')).toContainText('Checking your session');
  await expect(page.getByText('Access Denied', { exact: true })).toHaveCount(0);
  release();
  await expect(page.getByLabel('Lecture Name')).toBeVisible();
});
