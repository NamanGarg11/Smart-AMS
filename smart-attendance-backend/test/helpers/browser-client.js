import assert from 'node:assert/strict';

const origin = 'http://127.0.0.1:3000';
export async function browserClient(url, email, password) {
  const bootstrap = await fetch(url + '/api/auth/csrf');
  assert.equal(bootstrap.status, 200);
  const anonymous = bootstrap.headers.getSetCookie().find(value => value.startsWith('attendance_session='))?.split(';')[0];
  const csrf = (await bootstrap.json()).data.csrfToken;
  const login = await fetch(url + '/api/auth/login', { method: 'POST',
    headers: { Origin: origin, Cookie: anonymous, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200);
  const body = await login.json();
  const cookie = login.headers.getSetCookie().find(value => value.startsWith('attendance_session='))?.split(';')[0];
  assert.ok(cookie);
  const headers = { Origin: origin, Cookie: cookie, 'X-CSRF-Token': body.data.csrfToken, 'Content-Type': 'application/json' };
  return { cookie, csrf: body.data.csrfToken, async request(path, { method = 'GET', body } = {}) {
    const response = await fetch(url + path, { method, headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  } };
}
