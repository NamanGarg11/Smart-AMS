import type { components } from '../../../../packages/contracts/src/api';
import { test, expect, Page } from '@playwright/test';

const student = { id: 'student-fixture', name: 'Synthetic Student', role: 'student',
  class: 'BSc', section: 'A', department: 'Science', email: 'student@example.com', employeeId: 'S001' };
const history = { attendance: [], statistics: { totalClasses: 10, presentClasses: 7, lateClasses: 2,
  attendedClasses: 9, absentClasses: 1, attendancePercentage: 90 },
  coverage: { hasUnknownHistory: false }, pagination: { current: 1, pages: 1, total: 0 } };

// Intercepted planner fixtures compile against the same generated public DTO.
const plannerResponse = (forecast: components['schemas']['AttendanceForecast'], hasUnknownHistory = false): components['schemas']['PlannerResponse'] => ({
  success: true,
  data: { forecast, coverage: { scope: 'known_frozen_rosters', timezone: 'Asia/Kolkata',
    legacyRecords: 0, orphanRecords: 0, legacyCohortLectures: hasUnknownHistory ? 1 : 0, hasUnknownHistory },
  assumptions: ['Completed eligible lectures only', 'Present and late count as attended',
    'The remaining-class count is your hypothetical scenario, not a verified schedule',
    "Forecast only; follow your institution's attendance rules"] },
});

async function signIn(page: Page) {
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43) } } }));
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: student } } }));
  await page.route('**/api/lectures/student*', route => route.fulfill({ json: { success: true, data: { lectures: [], pagination: { current: 1, pages: 0, total: 0 } } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: history } }));
}

test('student planner submits a chosen scenario and shows a forecast with an explicit limit', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/attendance/planner*', route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('targetPercent')).toBe('75');
    expect(query.get('remainingClasses')).toBe('1');
    return route.fulfill({ json: plannerResponse({
      status: 'at_target', totalClasses: 10, attendedClasses: 9, targetPercent: 75,
      maxAdditionalMisses: 1, recoveryClasses: 0, remainingClasses: 1, forecastOnly: true,
      canReachTargetWithinScenario: true,
    }) });
  });
  await page.goto('/student/dashboard');
  await expect(page.getByRole('heading', { name: 'Can I skip?' })).toBeVisible();
  await page.getByLabel('Target attendance (%)').fill('75');
  await page.getByLabel('Remaining classes in your scenario').fill('1');
  await page.getByRole('button', { name: 'Calculate forecast' }).click();
  await expect(page.getByRole('status')).toContainText('At most 1 additional missed class');
  await expect(page.getByText('Forecast only. This is not permission to miss a class.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/sih-planner-mobile.png', fullPage: true });
});

test('planner withholds advice for unknown history and allows retry after API failure', async ({ page }) => {
  await signIn(page);
  let attempt = 0;
  await page.route('**/api/attendance/planner*', route => {
    if (attempt++ === 0) return route.fulfill({ status: 503, json: { success: false, message: 'Service temporarily unavailable' } });
    return route.fulfill({ json: plannerResponse({ status: 'incomplete_history',
      totalClasses: 10, attendedClasses: 9, targetPercent: 75, maxAdditionalMisses: null, recoveryClasses: null,
      remainingClasses: null, canReachTargetWithinScenario: null, forecastOnly: true }, true) });
  });
  await page.goto('/student/dashboard');
  await page.getByRole('button', { name: 'Calculate forecast' }).click();
  await expect(page.getByRole('region', { name: 'Can I skip?' }).getByRole('alert')).toContainText('Service temporarily unavailable');
  await page.getByRole('button', { name: 'Calculate forecast' }).click();
  await expect(page.getByRole('status')).toContainText('Historical enrollment is incomplete');
  await expect(page.getByRole('status')).not.toContainText('additional missed');
});

test('student history displays full-scope attended counts and an unknown-history notice', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    ...history, coverage: { hasUnknownHistory: true },
  } } }));
  await page.goto('/student/history');
  await expect(page.getByText('Attended (present + late)')).toBeVisible();
  await expect(page.getByText('Some historical enrollment is unknown. These totals cover recorded rosters only.')).toBeVisible();
});

test('teacher report shows an unknown denominator instead of a fabricated percentage', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: { ...student, role: 'teacher' } } } }));
  await page.route('**/api/lectures/fixture-lecture', route => route.fulfill({ json: { success: true, data: { lecture: {
    _id: 'fixture-lecture', lectureName: 'Physics', subject: 'Physics', class: 'BSc', section: 'A', teacherName: 'Synthetic Teacher',
    date: '2026-11-28T00:00:00Z', startTime: '09:00', endTime: '10:00', status: 'completed',
  } } } }));
  await page.route('**/api/attendance/lecture/fixture-lecture', route => route.fulfill({ json: { success: true, data: {
    lecture: { id: 'fixture-lecture', lectureName: 'Physics', subject: 'Physics', class: 'BSc', section: 'A', date: '2026-11-28T00:00:00Z' },
    attendance: [], statistics: { totalStudents: null, presentCount: 0, absentCount: null, lateCount: 0, attendancePercentage: null },
    coverage: { roster: 'unknown', boundaryReviewCount: 0 },
  } } }));
  await page.goto('/teacher/attendance/fixture-lecture');
  await expect(page.getByText('Historical roster is unknown. Absences and the attendance rate cannot be calculated.')).toBeVisible();
  await expect(page.getByText('null%')).not.toBeVisible();
});

test('student history pages server results and shows a retry on request failure', async ({ page }) => {
  await signIn(page);
  let requests = 0;
  await page.route('**/api/attendance/student*', route => {
    const current = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    if (requests++ === 1) return route.fulfill({ status: 503, json: { message: 'Temporary history outage' } });
    return route.fulfill({ json: { success: true, data: { ...history,
      attendance: [{ _id: `record-${current}`, lectureName: `Physics page ${current}`, teacherName: 'Synthetic Teacher',
        class: 'BSc', section: 'A', status: 'late', markedAt: '2026-11-28T10:00:00Z' }],
      pagination: { current, pages: 2, total: 21 },
    } } });
  });
  await page.goto('/student/history');
  await expect(page.getByText('Physics page 1')).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Temporary history outage' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry history' }).click();
  await expect(page.getByText('Physics page 2')).toBeVisible();
  await expect(page.getByText('Page 2 of 2 · 21 records')).toBeVisible();
});

test('student manual QR submission sends the captured payload and clears it on success', async ({ page }) => {
  await signIn(page);
  const payload = JSON.stringify({ sessionId: 'synthetic-session', lectureId: 'synthetic-lecture', token: 'synthetic-token' });
  await page.route('**/api/attendance/mark', route => {
    expect(route.request().postDataJSON()).toEqual({ qrData: payload });
    return route.fulfill({ json: { success: true, data: { lecture: { lectureName: 'Physics' } } } });
  });
  await page.goto('/student/scan');
  const input = page.getByPlaceholder('Paste the QR code data here...');
  await input.fill(payload);
  const completed = page.waitForResponse(response => response.url().endsWith('/api/attendance/mark'));
  await page.getByRole('button', { name: 'Mark Attendance', exact: true }).click();
  await completed;
  await expect(input).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Mark Attendance', exact: true })).toBeDisabled();
});

test('teacher QR display reload shows the server image and refreshes the same session', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: { ...student, role: 'teacher' } } } }));
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XcRkAAAAASUVORK5CYII=';
  const display = () => ({ sessionId, qrCodeDataURL: image, endTime: new Date(Date.now() + 60000).toISOString(),
    tokenGeneratedAt: new Date().toISOString(), isActive: true });
  await page.route(`**/api/qr/status/${sessionId}`, route => route.fulfill({ json: { success: true, data: display() } }));
  await page.route(`**/api/qr/refresh/${sessionId}`, route => route.fulfill({ json: { success: true, data: display() } }));
  await page.goto(`/teacher/qr-session/${sessionId}`);
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toHaveAttribute('src', image);
  const refreshed = page.waitForResponse(response => response.url().endsWith(`/api/qr/refresh/${sessionId}`));
  await refreshed;
  await expect(page.getByRole('img', { name: 'Attendance QR Code' })).toBeVisible();
});

for (const destination of ['/student/history', '/student/dashboard']) {
  test(`${destination} renders omitted and nullable historical marks/status without a fabricated date`, async ({ page }) => {
    await signIn(page);
    const row = { _id: 'a'.repeat(24), studentId: 'b'.repeat(24), studentName: student.name, studentEmployeeId: student.employeeId,
      lectureId: 'c'.repeat(24), lectureName: 'Historical Physics', class: 'BSc', section: 'A', teacherId: 'd'.repeat(24), teacherName: 'Synthetic Teacher' };
    const data: components['schemas']['StudentAttendancePage'] = { ...history,
      attendance: [row, { ...row, _id: 'e'.repeat(24), lectureName: 'Nullable Physics', status: null, markedAt: null, markedBy: null, lastCorrectedAt: null }],
      coverage: { scope: 'known_frozen_rosters', timezone: 'Asia/Kolkata', legacyRecords: 0, orphanRecords: 2, legacyCohortLectures: 0, hasUnknownHistory: true } };
    await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data } }));
    await page.goto(destination);
    await expect(page.getByText('Historical Physics', { exact: true })).toBeVisible();
    await expect(page.getByText('Not recorded', { exact: true })).toHaveCount(2);
    await expect(page.getByText('UNKNOWN', { exact: true })).toHaveCount(2);
    await expect(page.getByText(/Invalid Date|1970/)).toHaveCount(0);
  });
}
