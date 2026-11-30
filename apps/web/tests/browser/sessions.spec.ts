import { test, expect, Page } from '@playwright/test';

const user = { id: 'browser-student', name: 'Synthetic Student', role: 'student', department: 'Science',
  class: 'BSc', section: 'A', employeeId: 'S001', email: 'student@example.com' };
const anonymousCsrf = 'A'.repeat(43), authenticatedCsrf = 'B'.repeat(43);
async function dashboard(page: Page) {
  await page.route('**/api/lectures/student*', route => route.fulfill({ json: { success: true, data: { lectures: [], pagination: { current: 1, pages: 0, total: 0 } } } }));
  await page.route('**/api/attendance/student*', route => route.fulfill({ json: { success: true, data: {
    attendance: [], statistics: { totalClasses: 0, attendedClasses: 0, absentClasses: 0, attendancePercentage: 0 },
    coverage: { hasUnknownHistory: false }, pagination: { current: 1, pages: 0, total: 0 },
  } } }));
}

test('cookie login routes students correctly, reloads without localStorage and signs out server-side', async ({ page }) => {
  let loggedIn = false;
  await page.addInitScript(() => localStorage.setItem('token', 'obsolete-bearer-fixture'));
  await dashboard(page);
  await page.route('**/api/auth/profile', route => {
    expect(route.request().headers().authorization).toBeUndefined();
    return route.fulfill(loggedIn ? { json: { success: true, data: { user, csrfToken: authenticatedCsrf } } } :
      { status: 401, json: { success: false, message: 'Sign in is required' } });
  });
  await page.route('**/api/auth/csrf', route => route.fulfill({ headers: {
    'Set-Cookie': 'attendance_session=anonymous-fixture; Path=/; HttpOnly; SameSite=Lax',
  }, json: { success: true, data: { csrfToken: anonymousCsrf } } }));
  await page.route('**/api/auth/login', route => {
    expect(route.request().headers()['x-csrf-token']).toBe(anonymousCsrf);
    expect(route.request().headers().authorization).toBeUndefined();
    loggedIn = true;
    return route.fulfill({ headers: { 'Set-Cookie': 'attendance_session=authenticated-fixture; Path=/; HttpOnly; SameSite=Lax' },
      json: { success: true, data: { user, csrfToken: authenticatedCsrf } } });
  });
  await page.route('**/api/auth/logout', route => {
    expect(route.request().headers()['x-csrf-token']).toBe(authenticatedCsrf);
    expect(route.request().headers().cookie).toContain('attendance_session=authenticated-fixture');
    loggedIn = false;
    return route.fulfill({ headers: { 'Set-Cookie': 'attendance_session=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax' },
      json: { success: true, data: { csrfToken: null } } });
  });
  await page.goto('/auth/login');
  await page.getByPlaceholder('Enter your email').fill(user.email);
  await page.getByPlaceholder('Enter your password').fill('synthetic-password');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL(/\/student\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  expect(await page.evaluate(() => document.cookie)).not.toContain('attendance_session');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).toBeVisible();
  const signedOut = page.waitForResponse(response => response.url().endsWith('/api/auth/logout') &&
    response.request().method() === 'POST' && response.status() === 200);
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await signedOut;
  await expect(page).toHaveURL(/\/auth\/login$/);
  await page.goto('/student/dashboard');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});

test('temporary session-authority failure has a retry and does not become Access denied', async ({ page }) => {
  await dashboard(page);
  let calls = 0;
  await page.route('**/api/auth/profile', route => calls++ === 0 ? route.fulfill({ status: 503,
    json: { message: 'Session service temporarily unavailable' } }) : route.fulfill({ json: { success: true, data: { user } } }));
  await page.goto('/student/dashboard');
  await expect(page.getByRole('alert').filter({ hasText: 'Session service temporarily unavailable' })).toBeVisible();
  await expect(page.getByText('Access denied', { exact: true })).not.toBeVisible();
  await page.getByRole('button', { name: 'Retry session' }).click();
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).toBeVisible();
});

test('a failed logout preserves the authenticated UI and exposes a retryable error', async ({ page }) => {
  await dashboard(page);
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user, csrfToken: authenticatedCsrf } } }));
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 503, json: { message: 'Sign-out service temporarily unavailable' } }));
  await page.goto('/student/dashboard');
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Sign-out service temporarily unavailable' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).toBeVisible();
});

test('own session management revokes another session and confirms logout everywhere', async ({ page }) => {
  let loggedIn = true, other = true;
  await page.route('**/api/auth/profile', route => loggedIn ? route.fulfill({ json: { success: true, data: { user, csrfToken: authenticatedCsrf } } }) :
    route.fulfill({ status: 401, json: { message: 'Sign in is required' } }));
  await page.route('**/api/auth/sessions*', route => route.fulfill({ json: { success: true, data: {
    sessions: [{ id: 'current-session', current: true, createdAt: '2026-11-28T09:00:00Z', lastSeenAt: '2026-11-28T10:00:00Z' },
      ...(other ? [{ id: 'other-session', current: false, createdAt: '2026-11-27T09:00:00Z', lastSeenAt: '2026-11-27T10:00:00Z' }] : [])],
    pagination: { current: 1, pages: 1, total: other ? 2 : 1 },
  } } }));
  await page.route('**/api/auth/sessions/other-session', route => {
    expect(route.request().method()).toBe('DELETE');
    expect(route.request().headers()['x-csrf-token']).toBe(authenticatedCsrf);
    other = false;
    return route.fulfill({ json: { success: true, data: { currentSessionRevoked: false } } });
  });
  await page.route('**/api/auth/logout-all', route => {
    loggedIn = false;
    return route.fulfill({ json: { success: true, data: { csrfToken: null } } });
  });
  await page.goto('/account/sessions');
  await expect(page.getByRole('heading', { name: 'Your sessions' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out session other-session' }).click();
  await expect(page.getByRole('button', { name: 'Sign out session other-session' })).not.toBeVisible();
  await page.getByRole('button', { name: 'Sign out everywhere', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm sign out everywhere' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});

test('CSRF rejection is never automatically replayed and a reviewed retry obtains a fresh token', async ({ page }) => {
  let csrfCalls = 0, markCalls = 0;
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user } } }));
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { success: true, data: { csrfToken: String(++csrfCalls).repeat(43) } } }));
  await page.route('**/api/attendance/mark', route => {
    markCalls++;
    expect(route.request().headers()['x-csrf-token']).toBe(String(markCalls).repeat(43));
    return route.fulfill(markCalls === 1 ? { status: 403, json: { code: 'CSRF_INVALID', message: 'Session changed. Review and retry' } } :
      { json: { success: true, data: { lecture: { lectureName: 'Physics' } } } });
  });
  await page.goto('/student/scan');
  const input = page.getByPlaceholder('Paste the QR code data here...');
  await input.fill('{"sessionId":"fixture","lectureId":"fixture","token":"fixture"}');
  const button = page.getByRole('button', { name: 'Mark Attendance', exact: true });
  await button.click();
  await expect(button).toBeEnabled();
  expect(markCalls).toBe(1);
  await button.click();
  await expect(input).toHaveValue('');
  expect(markCalls).toBe(2); expect(csrfCalls).toBe(2);
});

test('an expired session detected by a protected request removes stale private content', async ({ page }) => {
  await dashboard(page);
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user, csrfToken: authenticatedCsrf } } }));
  await page.route('**/api/attendance/planner*', route => route.fulfill({ status: 401, json: { message: 'Session expired' } }));
  await page.goto('/student/dashboard');
  await page.getByRole('button', { name: 'Calculate forecast' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Student Dashboard' })).not.toBeVisible();
});

test('confirmed sign-out everywhere clears private UI even when a later profile check would fail', async ({ page }) => {
  let revoked = false;
  await page.route('**/api/auth/profile', route => revoked ? route.fulfill({ status: 503, json: { message: 'Authority outage after confirmed sign-out' } }) :
    route.fulfill({ json: { success: true, data: { user, csrfToken: authenticatedCsrf } } }));
  await page.route('**/api/auth/sessions*', route => route.fulfill({ json: { success: true, data: { sessions: [], pagination: { current: 1, pages: 0, total: 0 } } } }));
  await page.route('**/api/auth/logout-all', route => {
    revoked = true;
    return route.fulfill({ json: { success: true, data: { csrfToken: null } } });
  });
  await page.goto('/account/sessions');
  await page.getByRole('button', { name: 'Sign out everywhere', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm sign out everywhere' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your sessions' })).not.toBeVisible();
});

test('revoking the last session on a later page returns to a valid session page', async ({ page }) => {
  let removed = false;
  await page.route('**/api/auth/profile', route => route.fulfill({ json: { success: true, data: { user, csrfToken: authenticatedCsrf } } }));
  await page.route('**/api/auth/sessions*', route => {
    const pageNumber = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    const sessions = pageNumber === 1 ? [{ id: 'current-session', current: true, createdAt: '2026-11-28T09:00:00Z', lastSeenAt: '2026-11-28T10:00:00Z' }] :
      removed ? [] : [{ id: 'last-session', current: false, createdAt: '2026-11-27T09:00:00Z', lastSeenAt: '2026-11-27T10:00:00Z' }];
    return route.fulfill({ json: { success: true, data: { sessions, pagination: { current: pageNumber, pages: removed ? 1 : 2, total: removed ? 20 : 21 } } } });
  });
  await page.route('**/api/auth/sessions/last-session', route => {
    removed = true;
    return route.fulfill({ json: { success: true, data: { currentSessionRevoked: false } } });
  });
  await page.goto('/account/sessions');
  await page.getByRole('button', { name: 'Next sessions' }).click();
  await page.getByRole('button', { name: 'Sign out session last-session' }).click();
  await expect(page.getByText('This session', { exact: true })).toBeVisible();
});
