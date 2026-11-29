import { test, expect } from '@playwright/test';

test('a stalled CSRF bootstrap releases login for explicit retry without a late automatic login', async ({ page }) => {
  let signedIn = false, posts = 0;
  const user = { id: 'student-fixture', role: 'student', name: 'Synthetic Student', email: 'student@example.com',
    employeeId: 'S001', class: 'BSc', section: 'A', department: 'Science' };
  await page.route('**/api/auth/profile', route => signedIn
    ? route.fulfill({ json: { success: true, data: { user, csrfToken: 'C'.repeat(43) } } })
    : route.fulfill({ status: 401, json: { message: 'Not signed in' } }));
  let release: () => void = () => {}, waiting = false;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/csrf', async route => {
    waiting = true; await pending;
    await route.fulfill({ json: { success: true, data: { csrfToken: 'C'.repeat(43) } } }).catch(() => {});
  });
  await page.route('**/api/auth/login', route => {
    posts++; signedIn = true;
    return route.fulfill({ json: { success: true, data: { user, csrfToken: 'C'.repeat(43) } } });
  });
  await page.route('**/api/lectures/student*', route => route.fulfill({ json: { success: true, data: {
    lectures: [], pagination: { current: 1, pages: 0, total: 0 },
  } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    attendance: [], statistics: { totalClasses: 0, attendedClasses: 0, attendancePercentage: 0 }, coverage: { hasUnknownHistory: false },
  } } }));
  try {
    await page.clock.install();
    await page.goto('/auth/login');
    await page.getByLabel('Email address').fill('student@example.com');
    await page.getByLabel('Password', { exact: true }).fill('SyntheticPassword1');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect.poll(() => waiting).toBe(true);
    await page.clock.runFor(10050);
    await expect(page.getByRole('alert').filter({ hasText: 'Session verification timed out' })).toBeVisible();
    expect(posts).toBe(0);
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeEnabled();
    // The bootstrap may have reached its own HTTP deadline and been aborted.
    release();
    await page.clock.runFor(100);
    expect(posts).toBe(0);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page).toHaveURL(/\/student\/dashboard$/);
    expect(posts).toBe(1);
  } finally { release(); }
});
