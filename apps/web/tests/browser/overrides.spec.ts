import { test, expect } from '@playwright/test';

const lectureId = 'fixture-lecture';
const student = { id: 'fixture-student', name: 'Synthetic Student', employeeId: 'S001', email: 'student@example.com' };

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43) } } }));
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: {
    id: 'fixture-teacher', name: 'Synthetic Teacher', role: 'teacher', email: 'teacher@example.com', department: 'Science',
  } } } }));
  await page.route(`**/api/lectures/${lectureId}`, route => route.fulfill({ json: { success: true, data: { lecture: {
    _id: lectureId, lectureName: 'Physics', status: 'completed', date: '2026-11-28T00:00:00Z',
  } } } }));
});

function roster(status = 'absent', revision: number | null = null, enabled = true) {
  return { lecture: { id: lectureId, lectureName: 'Physics', subject: 'Physics', class: 'BSc', section: 'A',
    date: '2026-11-28T00:00:00Z', startTime: '09:00', endTime: '10:00' },
    attendance: [{ student, status, revision, markedAt: null, markedBy: revision ? 'TEACHER_OVERRIDE' : null,
      lastCorrectedAt: revision ? '2026-11-28T10:00:00Z' : null }],
    statistics: { totalStudents: 1, presentCount: status === 'present' ? 1 : 0,
      absentCount: status === 'absent' ? 1 : 0, lateCount: status === 'late' ? 1 : 0, attendancePercentage: status === 'absent' ? 0 : 100 },
    features: { attendanceOverridesEnabled: enabled }, coverage: { roster: 'frozen', boundaryReviewCount: 0 } };
}

test('teacher can review and confirm a no-phone attendance mark with a reason', async ({ page }) => {
  let current = roster();
  await page.route(`**/api/attendance/lecture/${lectureId}`, route => route.fulfill({ json: { success: true, data: current } }));
  await page.route(`**/api/attendance/lecture/${lectureId}/student/${student.id}/override`, route => {
    expect(route.request().postDataJSON()).toEqual({ status: 'present', reason: 'No phone; teacher verified attendance.', expectedRevision: null });
    current = roster('present', 1);
    return route.fulfill({ json: { success: true, data: { attendance: { status: 'present', revision: 1 } } } });
  });
  await page.goto(`/teacher/attendance/${lectureId}`);
  await page.getByRole('button', { name: `Edit attendance for ${student.name}` }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: `Update attendance: ${student.name}` })).toBeFocused();
  await page.getByLabel('New attendance status').selectOption('present');
  await page.getByLabel('Reason for this change').fill('No phone; teacher verified attendance.');
  await page.getByRole('button', { name: 'Review change' }).click();
  await expect(page.getByText('Confirm present for Synthetic Student')).toBeVisible();
  await page.screenshot({ path: '/tmp/sih-override-confirmation.png', fullPage: true });
  await page.getByRole('button', { name: 'Confirm and save' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Attendance saved' })).toBeVisible();
  await expect(page.getByText('Teacher updated', { exact: true })).toBeVisible();
});

test('version conflict requires reload and preserves the unsaved reason for review', async ({ page }) => {
  await page.route(`**/api/attendance/lecture/${lectureId}`, route => route.fulfill({ json: { success: true, data: roster('present', 1) } }));
  await page.route('**/override', route => route.fulfill({ status: 409, json: { success: false, message: 'Attendance changed. Reload before saving' } }));
  await page.goto(`/teacher/attendance/${lectureId}`);
  await page.getByRole('button', { name: `Edit attendance for ${student.name}` }).click();
  await page.getByLabel('New attendance status').selectOption('late');
  await page.getByLabel('Reason for this change').fill('Arrival confirmed by teacher.');
  await page.getByRole('button', { name: 'Review change' }).click();
  await page.getByRole('button', { name: 'Confirm and save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Attendance changed' })).toBeVisible();
  await expect(page.getByLabel('Reason for this change')).toHaveValue('Arrival confirmed by teacher.');
  await expect(page.getByRole('button', { name: 'Reload attendance' })).toBeVisible();
});

test('server feature hiding removes edit actions while owner audit history remains readable', async ({ page }) => {
  await page.route(`**/api/attendance/lecture/${lectureId}`, route => route.fulfill({ json: { success: true, data: roster('late', 2, false) } }));
  await page.route('**/audit*', route => route.fulfill({ json: { success: true, data: { entries: [{
    _id: 'audit-fixture', reason: 'Arrival time verified', actorId: 'fixture-teacher', createdAt: '2026-11-28T10:00:00Z',
    before: { status: 'present', revision: 1 }, after: { status: 'late', revision: 2 },
  }], pagination: { current: 1, pages: 1, total: 1 } } } }));
  await page.goto(`/teacher/attendance/${lectureId}`);
  await expect(page.getByRole('button', { name: `Edit attendance for ${student.name}` })).not.toBeVisible();
  await page.getByRole('button', { name: `View changes for ${student.name}` }).click();
  await expect(page.getByText('Arrival time verified')).toBeVisible();
  await expect(page.getByText('present → late')).toBeVisible();
});

test('student history identifies the corrected result without disclosing the private audit reason', async ({ page }) => {
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: { ...student, role: 'student', class: 'BSc', section: 'A' } } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    attendance: [{ _id: 'corrected', lectureName: 'Physics', teacherName: 'Synthetic Teacher', class: 'BSc', section: 'A',
      status: 'late', markedAt: '2026-11-28T10:00:00Z', lastCorrectedAt: '2026-11-28T10:01:00Z' }],
    statistics: { totalClasses: 1, attendedClasses: 1, absentClasses: 0, attendancePercentage: 100 },
    coverage: { hasUnknownHistory: false }, pagination: { current: 1, pages: 1, total: 1 },
  } } }));
  await page.goto('/student/history');
  await expect(page.getByText('Teacher updated · Contact your lecture teacher to review a disputed result.')).toBeVisible();
  await expect(page.getByText('LATE', { exact: true })).toBeVisible();
});

test('owner audit renders omitted and null legacy timestamps as not recorded', async ({ page }) => {
  await page.route(`**/api/attendance/lecture/${lectureId}`, route => route.fulfill({ json: { success: true, data: roster('late', 2, false) } }));
  const base = { attendanceId: 'aaaaaaaaaaaaaaaaaaaaaaaa', lectureId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    studentId: 'cccccccccccccccccccccccc', actorId: 'dddddddddddddddddddddddd', requestId: 'synthetic-request',
    reason: 'Synthetic attendance verified', after: { status: 'late', revision: 2, markedAt: null, markedBy: null } };
  await page.route('**/audit*', route => route.fulfill({ json: { success: true, data: { entries: [
    { ...base, _id: 'eeeeeeeeeeeeeeeeeeeeeeee' },
    { ...base, _id: 'ffffffffffffffffffffffff', before: null, createdAt: null },
  ], pagination: { current: 1, pages: 1, total: 2 } } } }));
  await page.goto(`/teacher/attendance/${lectureId}`);
  await page.getByRole('button', { name: `View changes for ${student.name}` }).click();
  await expect(page.getByText('Not recorded · Teacher ID:', { exact: false })).toHaveCount(2);
  await expect(page.getByText(/Invalid Date|1970/)).toHaveCount(0);
});
