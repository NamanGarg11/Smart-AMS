import { test, expect, Page } from '@playwright/test';

const sessionId = '11111111-1111-4111-8111-111111111111';
const lecture = (name: string, active = false) => ({ _id: name, lectureNumber: '1', lectureName: name,
  subject: 'Physics', class: 'BSc', section: 'A', date: '2026-11-28T00:00:00Z', startTime: '09:00', endTime: '10:00',
  status: active ? 'active' : 'completed', qrSessionActive: active, activeQrSessionId: active ? sessionId : undefined,
  qrSessionEndTime: new Date(Date.now() + 60000).toISOString(), presentStudents: 0, lateStudents: 2,
  attendedStudents: 2, totalStudents: 2, attendancePercentage: 100, rosterCoverage: 'frozen' });

async function teacher(page: Page) {
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43), user: {
    id: 'teacher-fixture', role: 'teacher', name: 'Synthetic Teacher', email: 'teacher@example.com', department: 'Science',
  } } } }));
  await page.route('**/api/attendance/report*', route => route.fulfill({ json: { success: true, data: {
    summary: { totalLectures: 2, coveredLectures: 2, totalOpportunities: 3, attended: 1, averageAttendance: 33 },
    coverage: { unknownRosterLectures: 0 }, report: [], pagination: { current: 1, pages: 2, total: 2 },
  } } }));
}

test('dashboard uses full-scope active sessions and roster-derived percentages instead of student counts', async ({ page }) => {
  await teacher(page);
  await page.route('**/api/lectures?*', route => route.fulfill({ json: { success: true, data: {
    lectures: [lecture('Recent Physics')], pagination: { current: 1, pages: 5, total: 23 },
    summary: { totalLectures: 23, activeSessions: 7 },
  } } }));
  await page.goto('/teacher/dashboard');
  await expect(page.getByRole('region', { name: 'Total lectures' })).toContainText('23');
  await expect(page.getByRole('region', { name: 'Active sessions' })).toContainText('7');
  await expect(page.getByRole('row').filter({ hasText: 'Recent Physics' })).toContainText('100%');
  await expect(page.getByRole('link', { name: 'Attendance for Recent Physics' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/sih-teacher-dashboard-mobile.png', fullPage: true });
});

test('lecture list keeps full-scope weighted totals across pages and retries failed reads', async ({ page }) => {
  await teacher(page);
  let failed = false;
  await page.route('**/api/lectures?*', route => {
    const current = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    if (current === 2 && !failed) { failed = true; return route.fulfill({ status: 503, json: { message: 'Temporary lecture outage' } }); }
    return route.fulfill({ json: { success: true, data: {
      lectures: [lecture(`Physics page ${current}`)], pagination: { current, pages: 2, total: 21 },
      summary: { totalLectures: 21, activeSessions: 7 },
    } } });
  });
  await page.goto('/teacher/lectures');
  await expect(page.getByRole('region', { name: 'Total lectures' })).toContainText('21');
  await expect(page.getByRole('region', { name: 'Active sessions' })).toContainText('7');
  await expect(page.getByRole('region', { name: 'Completed roster attendance' })).toContainText('33%');
  await expect(page.getByText('Physics page 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Temporary lecture outage' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry lectures' }).click();
  await expect(page.getByText('Physics page 2', { exact: true })).toBeVisible();
  await expect(page.getByText('Page 2 of 2 · 21 lectures')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Completed roster attendance' })).toContainText('33%');
});

for (const sort of ['status', 'attendance']) test(`changing server sort to ${sort} resets pagination and live QR links use the actual session ID`, async ({ page }) => {
  await teacher(page);
  await page.route('**/api/lectures?*', route => {
    const query = new URL(route.request().url()).searchParams;
    const current = Number(query.get('page') || 1), sort = query.get('sortBy') || 'date';
    return route.fulfill({ json: { success: true, data: {
      lectures: [lecture(`${sort} page ${current}`, true)], pagination: { current, pages: 2, total: 21 },
      summary: { totalLectures: 21, activeSessions: 7 },
    } } });
  });
  await page.goto('/teacher/lectures');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('date page 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Attendance (highest first)' })).toBeEnabled();
  await page.getByLabel('Sort lectures').selectOption(sort);
  await expect(page.getByText(`${sort} page 1`, { exact: true })).toBeVisible();
  await expect(page.getByText('Page 1 of 2 · 21 lectures')).toBeVisible();
  if (sort === 'attendance') await expect(page.getByText('Present + late across each frozen roster. Unknown rosters appear last.')).toBeVisible();
  const popupEvent = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'View QR' }).click();
  const popup = await popupEvent;
  await expect(popup).toHaveURL(new RegExp(`/teacher/qr-session/${sessionId}$`));
  await popup.close();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/sih-teacher-lectures-mobile.png', fullPage: true });
});

test('dashboard outage remains an explicit retry rather than a fabricated empty dashboard', async ({ page }) => {
  await teacher(page);
  let fail = true;
  await page.route('**/api/lectures?*', route => fail
    ? route.fulfill({ status: 503, json: { message: 'Dashboard temporarily unavailable' } })
    : route.fulfill({ json: { success: true, data: { lectures: [],
      pagination: { current: 1, pages: 0, total: 0 }, summary: { totalLectures: 0, activeSessions: 0 } } } }));
  await page.goto('/teacher/dashboard');
  await expect(page.getByRole('alert').filter({ hasText: 'Dashboard temporarily unavailable' })).toBeVisible();
  await expect(page.getByText('No lectures yet.', { exact: false })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Retry dashboard' }).click();
  await expect(page.getByText('No lectures yet.', { exact: false })).toBeVisible();
});

test('unknown historical rosters withhold average and per-lecture percentages', async ({ page }) => {
  await teacher(page);
  await page.route('**/api/attendance/report*', route => route.fulfill({ json: { success: true, data: {
    summary: { totalLectures: 1, coveredLectures: 0, averageAttendance: null }, coverage: { unknownRosterLectures: 1 },
  } } }));
  await page.route('**/api/lectures?*', route => route.fulfill({ json: { success: true, data: {
    lectures: [{ ...lecture('Legacy Physics'), attendancePercentage: null, rosterCoverage: 'unknown' }],
    pagination: { current: 1, pages: 1, total: 1 }, summary: { totalLectures: 1, activeSessions: 0 },
  } } }));
  await page.goto('/teacher/lectures');
  await expect(page.getByRole('region', { name: 'Completed roster attendance' })).toContainText('Unknown');
  await expect(page.getByText('Historical roster unknown', { exact: true })).toBeVisible();
  await expect(page.getByText('Some completed lectures have unknown rosters. The attendance average covers frozen rosters only.')).toBeVisible();
});

test('a shrinking result set clamps the current page without showing a false empty list', async ({ page }) => {
  await teacher(page);
  let shrunk = false;
  await page.route('**/api/lectures?*', route => {
    const current = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    if (current === 2) shrunk = true;
    return route.fulfill({ json: { success: true, data: {
      lectures: current === 2 ? [] : [lecture('Remaining Physics')],
      pagination: { current, pages: shrunk ? 1 : 2, total: shrunk ? 1 : 21 },
      summary: { totalLectures: shrunk ? 1 : 21, activeSessions: 0 },
    } } });
  });
  await page.goto('/teacher/lectures');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 1 of 1 · 1 lectures')).toBeVisible();
  await expect(page.getByText('Remaining Physics', { exact: true })).toBeVisible();
  await expect(page.getByText('No lectures created yet')).toHaveCount(0);
});

for (const sort of ['status', 'attendance']) test(`a late page response cannot overwrite a newer ${sort} sort`, async ({ page }) => {
  await teacher(page);
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  let waiting = false;
  await page.route('**/api/lectures?*', async route => {
    const query = new URL(route.request().url()).searchParams;
    const current = Number(query.get('page') || 1), sort = query.get('sortBy') || 'date';
    if (current === 2) { waiting = true; await pending; }
    await route.fulfill({ json: { success: true, data: { lectures: [lecture(`${sort} page ${current}`)],
      pagination: { current, pages: 2, total: 21 }, summary: { totalLectures: 21, activeSessions: 0 },
    } } }).catch(() => {});
  });
  try {
    await page.goto('/teacher/lectures');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect.poll(() => waiting).toBe(true);
    const cancelled = page.waitForEvent('requestfailed', request => new URL(request.url()).searchParams.get('page') === '2');
    await page.getByLabel('Sort lectures').selectOption(sort);
    await expect(page.getByText(`${sort} page 1`, { exact: true })).toBeVisible();
    release(); await cancelled;
    await expect(page.getByText('date page 2', { exact: true })).toHaveCount(0);
    await expect(page.getByText(`${sort} page 1`, { exact: true })).toBeVisible();
  } finally { release(); }
});

test('an interrupted QR start is explicitly retried and recovers the same session', async ({ page }) => {
  await teacher(page);
  let starts = 0;
  await page.route('**/api/lectures?*', route => route.fulfill({ json: { success: true, data: {
    lectures: [{ ...lecture('Scheduled Physics', starts > 0), status: starts > 0 ? 'active' : 'scheduled',
      rosterCoverage: starts > 0 ? 'frozen' : 'unknown', attendancePercentage: starts > 0 ? 100 : null }],
    pagination: { current: 1, pages: 1, total: 1 }, summary: { totalLectures: 1, activeSessions: starts > 0 ? 1 : 0 },
  } } }));
  await page.route('**/api/lectures/*/start-qr', route => ++starts === 1 ? route.abort('failed') : route.fulfill({
    json: { success: true, data: { sessionId } },
  }));
  await page.goto('/teacher/lectures');
  await expect(page.getByText('Roster freezes when attendance starts', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start QR' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'QR start could not be confirmed' })).toBeVisible();
  expect(starts).toBe(1);
  const popupEvent = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Start QR' }).click();
  const popup = await popupEvent;
  await expect(popup).toHaveURL(new RegExp(`/teacher/qr-session/${sessionId}$`));
  await popup.close();
  await expect(page.getByRole('link', { name: 'View QR' })).toHaveAttribute('href', `/teacher/qr-session/${sessionId}`);
  expect(starts).toBe(2);
});

test('leaving during a QR start cancels the request without opening a late popup', async ({ page }) => {
  await teacher(page);
  await page.route('**/api/lectures?*', route => route.fulfill({ json: { success: true, data: {
    lectures: [{ ...lecture('Scheduled Physics'), status: 'scheduled' }, { ...lecture('Scheduled Chemistry'), status: 'scheduled' }],
    pagination: { current: 1, pages: 1, total: 2 }, summary: { totalLectures: 2, activeSessions: 0 },
  } } }));
  let starts = 0, popups = 0;
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  page.on('popup', async popup => { popups++; await popup.close(); });
  await page.route('**/api/lectures/*/start-qr', async route => {
    starts++; await pending;
    await route.fulfill({ json: { success: true, data: { sessionId } } }).catch(() => {});
  });
  try {
    await page.goto('/teacher/lectures');
    const buttons = page.getByRole('button', { name: 'Start QR' });
    await buttons.first().evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
    await expect.poll(() => starts).toBe(1);
    await expect(buttons.last()).toBeDisabled();
    const cancelled = page.waitForEvent('requestfailed', request => request.url().endsWith('/start-qr'));
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page).toHaveURL(/\/teacher\/dashboard$/);
    release(); await cancelled;
    expect(popups).toBe(0); expect(starts).toBe(1);
  } finally { release(); }
});
