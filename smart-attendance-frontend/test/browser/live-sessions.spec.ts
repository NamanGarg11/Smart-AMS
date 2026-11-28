import { test, expect } from '@playwright/test';

test('real browser signs in through the Next proxy, reloads and revokes its Mongo-backed session', async ({ page, context }) => {
  // No API interception: this exercises Next -> Express -> disposable MongoDB.
  await page.goto('/auth/login');
  await page.getByPlaceholder('Enter your email').fill('student-live@example.com');
  await page.getByPlaceholder('Enter your password').fill('SyntheticPassword1');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL(/\/student\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).toBeVisible();
  const cookie = (await context.cookies()).find(value => value.name === 'attendance_session');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Lax');
  expect(await page.evaluate(() => document.cookie)).not.toContain('attendance_session');
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).toBeVisible();
  await page.goto('/account/sessions');
  await expect(page.getByText('This session', { exact: true })).toBeVisible();
  await page.screenshot({ path: '/tmp/sih-live-sessions-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Sign out everywhere', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm sign out everywhere' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  expect((await context.cookies()).some(value => value.name === 'attendance_session')).toBe(false);
});
