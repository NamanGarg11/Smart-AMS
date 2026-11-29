import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

test('attendance CSV preserves row boundaries and escapes formula-like cells with an explicit timezone', async ({ page }) => {
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user: {
    id: 'teacher-fixture', role: 'teacher', name: 'Synthetic Teacher', email: 'teacher@example.com',
  } } } }));
  const lecture = { _id: 'fixture-lecture', id: 'fixture-lecture', lectureName: 'Physics', subject: 'Physics', class: 'BSc',
    section: 'A', date: '2026-11-28T00:00:00Z', startTime: '09:00', endTime: '10:00', status: 'completed' };
  await page.route('**/api/lectures/fixture-lecture', route => route.fulfill({ json: { success: true, data: { lecture } } }));
  await page.route('**/api/attendance/lecture/fixture-lecture', route => route.fulfill({ json: { success: true, data: {
    lecture, attendance: [{ student: { id: 'student-fixture', name: '=1+2,"Synthetic"\nStudent', employeeId: '+S001',
      email: 'student@example.com' }, status: 'late', markedAt: '2026-11-28T00:00:00Z', markedBy: 'QR_SCAN' },
      { student: { id: 'legacy-fixture', name: 'Synthetic Legacy', employeeId: 'S002', email: null },
        status: 'absent', markedAt: null, markedBy: null }],
    statistics: { totalStudents: null, presentCount: 0, lateCount: 1, absentCount: null, attendancePercentage: null },
    coverage: { roster: 'unknown', boundaryReviewCount: 0 },
  } } }));
  await page.goto('/teacher/attendance/fixture-lecture');
  await page.getByRole('combobox').selectOption('present');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('Physics-attendance.csv');
  const file = await download.path();
  expect(file).not.toBeNull();
  const text = await readFile(file!, 'utf8');
  expect(text).toBe('\ufeff"Name","Employee ID","Email","Status","Marked At (Asia/Kolkata)"\r\n' +
    '"\t=1+2,""Synthetic""\nStudent","\t+S001","student@example.com","LATE","28/11/2026, 05:30:00"\r\n' +
    '"Synthetic Legacy","S002","","ABSENT","Not marked"\r\n');
});
