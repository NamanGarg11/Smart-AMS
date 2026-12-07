import { test, expect } from '@playwright/test';

test('teacher invitation stays in memory after fragment removal, supports explicit retry and disappears on reload', async ({ page }) => {
  const token = 'I'.repeat(43), csrfToken = 'C'.repeat(43);
  const teacher = { id: 'invited-teacher', role: 'teacher', name: 'Synthetic Teacher', email: 'invited@example.com',
    employeeId: 'T900', department: 'Science' };
  const urls: string[] = [];
  page.on('request', request => { urls.push(request.url()); });
  await page.route('**/api/auth/profile', route => route.fulfill({ status: 401, json: { success: false, message: 'Sign in is required' } }));
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken } } }));
  await page.route('**/api/lectures?*', route => route.fulfill({ json: { success: true, data: {
    lectures: [], summary: { totalLectures: 0, activeSessions: 0 }, pagination: { current: 1, pages: 0, total: 0 },
  } } }));
  await page.route('**/api/attendance/report*', route => route.fulfill({ json: { success: true, data: {
    report: [], summary: { totalLectures: 0, coveredLectures: 0, totalOpportunities: 0, attended: 0, averageAttendance: null },
    coverage: { unknownRosterLectures: 0 }, pagination: { current: 1, pages: 0, total: 0 },
  } } }));
  let posts = 0;
  await page.route('**/api/auth/register', route => {
    posts++;
    expect(route.request().headers()['x-csrf-token']).toBe(csrfToken);
    expect(route.request().postDataJSON()).toMatchObject({ role: 'teacher', inviteToken: token, email: teacher.email,
      employeeId: teacher.employeeId, department: teacher.department });
    expect(route.request().postDataJSON()).not.toHaveProperty('class');
    return route.fulfill(posts === 1 ? { status: 403, json: { success: false,
      message: 'Teacher accounts are institution-managed. Contact your institution' } } :
      { json: { success: true, data: { user: teacher, csrfToken } } });
  });
  await page.goto('/auth/register#invite=' + token);
  await expect(page).toHaveURL(/\/auth\/register$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Activate your teacher account' })).toBeVisible();
  await expect(page.getByLabel('Role', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Class', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Invitations expire and can be used once/)).toBeVisible();
  const browserState = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, history: history.state }));
  expect(browserState).not.toContain(token);
  for (const [label, value] of [['Full Name', teacher.name], ['Email', teacher.email], ['Teacher ID', teacher.employeeId],
    ['Department', teacher.department], ['Password', 'Synthetic123'], ['Confirm Password', 'Synthetic123']]) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByLabel('Confirm Password', { exact: true }).press('Enter');
  await expect(page.locator('form').getByRole('alert')).toContainText('Contact your institution');
  await expect(page.getByText(/Invitations expire and can be used once/)).toBeVisible();
  expect(posts).toBe(1);
  await page.getByLabel('Confirm Password', { exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/teacher\/dashboard$/);
  expect(posts).toBe(2);
  expect(urls.every(url => !url.includes(token))).toBe(true);
  // A reload after address cleanup cannot recover a secret from browser storage.
  await page.goto('/auth/register#invite=' + token); await expect(page).toHaveURL(/\/auth\/register$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Teacher — institution-managed' })).toBeDisabled();
  await page.goto('/auth/register#invite=invalid');
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Teacher — institution-managed' })).toBeDisabled();
});
