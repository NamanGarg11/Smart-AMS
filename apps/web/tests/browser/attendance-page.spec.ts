import { test, expect, type Page } from '@playwright/test';

test.use({ actionTimeout: 5000, locale: 'en-US', timezoneId: 'America/New_York' });
const id = 'recovery-lecture';
const student = { id: 'recovery-student', name: 'Synthetic Student', employeeId: 'S001', email: 'student@example.com' };
const lecture = { id, _id: id, lectureName: 'Synthetic Mechanics', subject: 'Physics', class: 'BSc', section: 'A',
  date: '2026-11-28T00:00:00Z', startTime: '09:00', endTime: '10:00', status: 'completed' };
function roster(name = student.name) {
  return { lecture, attendance: [{ student: { ...student, name }, status: 'late', revision: 1,
    markedAt: '2026-11-28T00:00:00Z', markedBy: 'QR_SCAN' }],
    statistics: { totalStudents: null, presentCount: 0, absentCount: null, lateCount: 1, attendancePercentage: null },
    coverage: { roster: 'unknown', boundaryReviewCount: 0 }, features: { attendanceOverridesEnabled: true } };
}
const success = (data: unknown) => ({ json: { success: true, data } });
const outage = { status: 503, json: { message: 'Synthetic read outage' } };
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
async function rendered(page: Page) { await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))); }
test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/profile', route => route.fulfill(success({ user: {
    id: 'recovery-teacher', name: 'Synthetic Teacher', role: 'teacher', email: 'teacher@example.com',
  } })));
  await page.route('**/api/auth/csrf', route => route.fulfill(success({ csrfToken: 'R'.repeat(43) })));
  await page.route(`**/api/lectures/${id}`, route => route.fulfill(success({ lecture })));
  await page.route(`**/api/attendance/lecture/${id}`, route => route.fulfill(success(roster())));
});

test('initial service failure has persistent explicit retry and never claims a missing lecture', async ({ page }) => {
  let reads = 0;
  await page.route(`**/api/attendance/lecture/${id}`, route => route.fulfill(++reads === 1 ? outage : success(roster())));
  await page.goto(`/teacher/attendance/${id}`);
  await expect(page.getByRole('alert').filter({ hasText: /unable to load attendance/i })).toBeVisible();
  await expect(page.getByText('Lecture not found', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry attendance' })).toBeVisible();
  expect(reads).toBe(1);
  await page.getByRole('button', { name: 'Retry attendance' }).click();
  await expect(page.getByRole('heading', { name: lecture.lectureName, exact: true })).toBeVisible();
  expect(reads).toBe(2);
});

test('only HTTP 404 shows lecture not found', async ({ page }) => {
  await page.route(`**/api/lectures/${id}`, route => route.fulfill({ status: 404, json: { message: 'Missing fixture' } }));
  await page.goto(`/teacher/attendance/${id}`);
  await expect(page.getByRole('heading', { name: 'Lecture not found' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry attendance' })).toHaveCount(0);
});

test('network refresh failure preserves roster, unknown totals and unsaved correction reason', async ({ page }) => {
  await page.goto(`/teacher/attendance/${id}`);
  await page.getByRole('button', { name: `Edit attendance for ${student.name}` }).click();
  await page.getByLabel('Reason for this change').fill('Arrival verified by teacher.');
  await page.route(`**/api/attendance/lecture/${id}`, route => route.abort('failed'));
  await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: /showing previously loaded attendance/i })).toBeVisible();
  await expect(page.getByLabel('Reason for this change')).toHaveValue('Arrival verified by teacher.');
  await expect(page.getByRole('cell', { name: student.employeeId, exact: true })).toBeVisible();
  await expect(page.getByText('Unknown', { exact: true })).toHaveCount(3);
});

for (const result of ['success', 'failure'] as const) {
  test(`newer same-lecture refresh wins over an older ${result} and cancels old read`, async ({ page }) => {
    await page.goto(`/teacher/attendance/${id}`);
    await expect(page.getByRole('cell', { name: student.employeeId })).toBeVisible();
    const release = deferred(), finished = deferred(); let reads = 0;
    await page.route(`**/api/attendance/lecture/${id}`, async route => {
      if (++reads === 1) {
        await release.promise;
        try { await route.fulfill(result === 'success' ? success(roster('Old response')) : outage); }
        catch { /* Client cancellation can close the intercepted request. */ }
        finally { finished.resolve(); }
      } else await route.fulfill(success(roster('Latest response')));
    });
    const cancelled = page.waitForEvent('requestfailed', { predicate: request => request.url().endsWith(`/api/attendance/lecture/${id}`), timeout: 3000 });
    await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click();
    await expect.poll(() => reads).toBe(1);
    await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click(); await cancelled;
    await expect(page.getByRole('cell').filter({ hasText: 'Latest response' })).toBeVisible();
    release.resolve(); await finished.promise; await rendered(page);
    await expect(page.getByRole('cell').filter({ hasText: 'Latest response' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: /previously loaded|unable to load/i })).toHaveCount(0);
    await expect(page.getByText(/Refreshing attendance/)).toHaveCount(0);
  });
}

test('leaving pending reads cancels lecture and roster requests with no late notification', async ({ page }) => {
  const release = deferred(), lectureDone = deferred(), rosterDone = deferred(); const started = new Set<string>();
  for (const [url, data, done] of [[`/api/lectures/${id}`, { lecture }, lectureDone],
    [`/api/attendance/lecture/${id}`, roster(), rosterDone]] as const) {
    await page.route(`**${url}`, async route => {
      started.add(url); await release.promise;
      try { await route.fulfill(success(data)); } catch { /* Cancelled request. */ } finally { done.resolve(); }
    });
  }
  const nextLecture = { ...lecture, id: 'next-lecture', _id: 'next-lecture', lectureName: 'Next Mechanics' };
  await page.route('**/api/lectures/next-lecture', route => route.fulfill(success({ lecture: nextLecture })));
  await page.route('**/api/attendance/lecture/next-lecture', route => route.fulfill(success({ ...roster('Next student'), lecture: nextLecture })));
  await page.route('**/api/attendance/report*', route => route.fulfill(success({ summary: { averageAttendance: null }, coverage: { unknownRosterLectures: 0 } })));
  await page.route('**/api/lectures?*', route => route.fulfill(success({ lectures: [nextLecture], summary: { totalLectures: 0, activeSessions: 0 }, pagination: { current: 1, pages: 0, total: 0 } })));
  await page.goto(`/teacher/attendance/${id}`); await expect.poll(() => started.size).toBe(2);
  const cancellations = [...started].map(url => page.waitForEvent('requestfailed', { predicate: request => request.url().endsWith(url), timeout: 3000 }));
  await page.getByRole('link', { name: 'Lectures', exact: true }).last().click();
  await expect(page).toHaveURL(/\/teacher\/lectures$/); await Promise.all(cancellations);
  await page.getByRole('link', { name: 'Attendance', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Next Mechanics', exact: true })).toBeVisible();
  release.resolve(); await Promise.all([lectureDone.promise, rosterDone.promise]); await rendered(page);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect(page.getByText(lecture.lectureName, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Next Mechanics', exact: true })).toBeVisible();
});

test('successful correction with failed reload retains reason and guard without replaying mutation', async ({ page }) => {
  let writes = 0, failedReloads = 0;
  await page.route(`**/api/attendance/lecture/${id}`, route => route.fulfill(writes && ++failedReloads <= 2 ? outage : success(roster())));
  await page.route('**/override', route => { writes++; return route.fulfill(success({ attendance: { status: 'present', revision: 2 } })); });
  await page.goto(`/teacher/attendance/${id}`);
  await page.getByRole('button', { name: `Edit attendance for ${student.name}` }).click();
  await page.getByLabel('New attendance status').selectOption('present');
  await page.getByLabel('Reason for this change').fill('Teacher verified arrival.');
  await page.getByRole('button', { name: 'Review change' }).click(); await page.getByRole('button', { name: 'Confirm and save' }).click();
  await expect(page.getByRole('button', { name: 'Reload attendance', exact: true })).toBeVisible();
  await expect(page.getByLabel('Reason for this change')).toHaveValue('Teacher verified arrival.');
  await expect(page.getByRole('status').filter({ hasText: 'Attendance saved' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Review change', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reload attendance', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Unable to reload attendance' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review change', exact: true })).toHaveCount(0); expect(writes).toBe(1);
  await page.getByRole('button', { name: 'Reload attendance', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review change', exact: true })).toBeVisible();
  await expect(page.getByLabel('Reason for this change')).toHaveValue('Teacher verified arrival.'); expect(writes).toBe(1);
});

test('superseding a post-correction reload cannot show a false save confirmation or unlock another save', async ({ page }) => {
  const release = deferred(), finished = deferred(); let writes = 0, readsAfterWrite = 0;
  await page.route(`**/api/attendance/lecture/${id}`, async route => {
    if (writes && ++readsAfterWrite === 1) {
      await release.promise;
      try { await route.fulfill(success(roster('Superseded response'))); } catch { /* Cancelled read. */ }
      finally { finished.resolve(); }
    } else await route.fulfill(success(roster()));
  });
  await page.route('**/override', route => { writes++; return route.fulfill(success({ attendance: { status: 'present', revision: 2 } })); });
  await page.goto(`/teacher/attendance/${id}`);
  await page.getByRole('button', { name: `Edit attendance for ${student.name}` }).click();
  await page.getByLabel('Reason for this change').fill('Teacher verified arrival.');
  await page.getByRole('button', { name: 'Review change' }).click();
  await page.getByRole('button', { name: 'Confirm and save' }).click();
  await expect.poll(() => readsAfterWrite).toBe(1);
  await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reload attendance', exact: true })).toBeVisible();
  release.resolve(); await finished.promise; await rendered(page);
  await expect(page.getByLabel('Reason for this change')).toHaveValue('Teacher verified arrival.');
  await expect(page.getByRole('button', { name: 'Review change', exact: true })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Attendance saved' })).toHaveCount(0);
  expect(writes).toBe(1);
});

test('India dates, keyboard filter, contained scrolling and scoped print retain factual filtered output', async ({ page }) => {
  await page.goto(`/teacher/attendance/${id}`);
  await expect(page.getByText('28/11/2026', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell').filter({ hasText: '28/11/2026, 05:30:00 IST' })).toBeVisible();
  await expect(page.getByText('09:00 - 10:00 IST', { exact: true })).toBeVisible();
  const filter = page.getByLabel('Filter by Status:');
  await filter.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(filter).toHaveValue('present');
  await expect(page.getByText('No students found with "present" status')).toBeVisible(); await filter.selectOption('late');
  const region = page.getByRole('region', { name: 'Attendance table' });
  await region.focus(); await expect(region).toBeFocused(); const before = await region.evaluate(element => element.scrollLeft);
  await page.keyboard.press('ArrowRight'); await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBeGreaterThan(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole('table')).toHaveAccessibleName(/student attendance.*late/i);
  await expect(page.getByRole('columnheader', { name: 'Marked At (IST)' })).toHaveAttribute('scope', 'col');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation')).toBeHidden(); await expect(filter).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print', exact: false })).toBeHidden();
  await expect(page.getByRole('button', { name: /Edit attendance for/ })).toBeHidden();
  await expect(page.getByRole('heading', { name: lecture.lectureName, exact: true })).toBeVisible();
  await expect(page.getByText('Historical roster is unknown.', { exact: false })).toBeVisible();
  await expect(page.getByRole('cell', { name: student.employeeId, exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Marked At (IST)' })).toBeVisible();
});

test('owner roster renders omitted and null frozen identity without breaking the page', async ({ page }) => {
  const data = roster();
  await page.route(`**/api/attendance/lecture/${id}`, route => route.fulfill(success({ ...data,
    attendance: [
      { ...data.attendance[0], student: { id: student.id } },
      { ...data.attendance[0], student: { id: 'nullable-student', name: null, employeeId: null, email: null } },
    ], features: { attendanceOverridesEnabled: false },
  })));
  await page.goto(`/teacher/attendance/${id}`);
  await expect(page.getByRole('heading', { name: lecture.lectureName, exact: true })).toBeVisible();
  await expect(page.getByText('Unknown', { exact: true })).toHaveCount(5);
  await expect(page.getByRole('cell', { name: 'LATE', exact: false })).toHaveCount(2);
});
