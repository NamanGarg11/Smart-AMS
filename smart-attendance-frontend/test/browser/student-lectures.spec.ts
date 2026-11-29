import { test, expect, Page } from '@playwright/test';

test.use({ timezoneId: 'America/Los_Angeles' });
const lecture = (name: string) => ({ _id: name, lectureName: name, subject: 'Physics', lectureNumber: '1',
  class: 'BSc', section: 'A', teacherName: 'Synthetic Teacher', date: '2026-11-28T00:00:00Z',
  startTime: '09:00', endTime: '10:00', status: 'scheduled', qrSessionActive: false });

async function student(page: Page) {
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: {
    id: 'student-fixture', role: 'student', name: 'Synthetic Student', employeeId: 'S001',
    email: 'student@example.com', class: 'BSc', section: 'A', department: 'Science',
  } } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    attendance: [], statistics: { totalClasses: 10, attendedClasses: 9, attendancePercentage: 90 },
    coverage: { hasUnknownHistory: false }, pagination: { current: 1, pages: 1, total: 0 },
  } } }));
}

test('default lecture day and Today use India rather than UTC or browser timezone', async ({ page }) => {
  await student(page);
  await page.clock.install({ time: new Date('2026-11-28T19:00:00Z') });
  await page.route('**/api/lectures/student*', route => route.fulfill({ json: { success: true, data: {
    lectures: [], pagination: { current: 1, pages: 0, total: 0 },
  } } }));
  await page.goto('/student/lectures');
  await expect(page.getByLabel('Lecture date (Asia/Kolkata)')).toHaveValue('2026-11-29');
  await page.getByLabel('Lecture date (Asia/Kolkata)').fill('2026-11-27');
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByLabel('Lecture date (Asia/Kolkata)')).toHaveValue('2026-11-29');
});

test('student lectures page server results and retry failures without inventing an empty day', async ({ page }) => {
  await student(page);
  let fail = true;
  await page.route('**/api/lectures/student*', route => {
    const current = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    if (current === 2 && fail) { fail = false; return route.fulfill({ status: 503, json: { message: 'Temporary schedule outage' } }); }
    return route.fulfill({ json: { success: true, data: { lectures: [lecture(`Physics page ${current}`)],
      pagination: { current, pages: 2, total: 21 } } } });
  });
  await page.goto('/student/lectures');
  await expect(page.getByText('Physics page 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Temporary schedule outage' })).toBeVisible();
  await expect(page.getByText('No lectures scheduled', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry lectures' }).click();
  await expect(page.getByText('Physics page 2', { exact: true })).toBeVisible();
  await expect(page.getByText('Page 2 of 2 · 21 lectures')).toBeVisible();
});

test('changing date resets pagination and cancels a delayed old page response', async ({ page }) => {
  await student(page);
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  let waiting = false;
  await page.route('**/api/lectures/student*', async route => {
    const query = new URL(route.request().url()).searchParams;
    const current = Number(query.get('page') || 1);
    if (current === 2) { waiting = true; await pending; }
    await route.fulfill({ json: { success: true, data: { lectures: [lecture(`${query.get('date')} page ${current}`)],
      pagination: { current, pages: 2, total: 21 } } } }).catch(() => {});
  });
  try {
    await page.goto('/student/lectures');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect.poll(() => waiting).toBe(true);
    const cancelled = page.waitForEvent('requestfailed', request => new URL(request.url()).searchParams.get('page') === '2');
    await page.getByLabel('Lecture date (Asia/Kolkata)').fill('2026-11-27');
    await expect(page.getByText('2026-11-27 page 1', { exact: true })).toBeVisible();
    release(); await cancelled;
    await expect(page.getByText('Page 1 of 2 · 21 lectures')).toBeVisible();
  } finally { release(); }
});

test('student dashboard exposes full today count and uses India date and full report statistics', async ({ page }) => {
  await student(page);
  await page.clock.install({ time: new Date('2026-11-28T19:00:00Z') });
  await page.route('**/api/lectures/student*', route => {
    expect(new URL(route.request().url()).searchParams.get('date')).toBe('2026-11-29');
    return route.fulfill({ json: { success: true, data: { lectures: [lecture('Today preview')],
      pagination: { current: 1, pages: 5, total: 23 } } } });
  });
  await page.goto('/student/dashboard');
  await expect(page.getByRole('region', { name: 'Attended lectures' })).toContainText('9');
  await expect(page.getByRole('region', { name: 'Attendance rate' })).toContainText('90%');
  await expect(page.getByRole('link', { name: "View all today's lectures (23)" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/sih-student-dashboard-mobile.png', fullPage: true });
});

test('dashboard read failures are retryable without presenting zero attendance or an empty day', async ({ page }) => {
  await student(page);
  let fail = true;
  await page.route('**/api/lectures/student*', route => fail
    ? route.fulfill({ status: 503, json: { message: 'Student dashboard unavailable' } })
    : route.fulfill({ json: { success: true, data: { lectures: [], pagination: { current: 1, pages: 0, total: 0 } } } }));
  await page.goto('/student/dashboard');
  await expect(page.getByRole('alert').filter({ hasText: 'Student dashboard unavailable' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Attendance rate' })).toContainText('Unavailable');
  await expect(page.getByText('No lectures scheduled for today!', { exact: false })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Retry dashboard' }).click();
  await expect(page.getByRole('region', { name: 'Attendance rate' })).toContainText('90%');
});

test('student pagination clamps when the last page disappears and All dates omits the day filter', async ({ page }) => {
  await student(page);
  let shrunk = false;
  const dates: Array<string | null> = [];
  await page.route('**/api/lectures/student*', route => {
    const query = new URL(route.request().url()).searchParams;
    const current = Number(query.get('page') || 1);
    dates.push(query.get('date'));
    if (current === 2) shrunk = true;
    return route.fulfill({ json: { success: true, data: {
      lectures: current === 2 ? [] : [lecture('Remaining Physics')],
      pagination: { current, pages: shrunk ? 1 : 2, total: shrunk ? 1 : 21 },
    } } });
  });
  await page.goto('/student/lectures');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 1 of 1 · 1 lectures')).toBeVisible();
  await expect(page.getByText('Remaining Physics', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'All dates', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lectures across all dates' })).toBeVisible();
  await expect.poll(() => dates.at(-1)).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/sih-student-lectures-mobile.png', fullPage: true });
});
