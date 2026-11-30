import assert from 'node:assert/strict';
import { test } from 'node:test';

// Import inside tests so missing discovery behavior is reported as a test failure.
test('a configured site origin must be an exact public HTTPS origin', async () => {
  const { siteOrigin } = await import('../src/lib/public-discovery.ts');
  assert.equal(siteOrigin(undefined), undefined);
  assert.equal(siteOrigin('https://attendance.example.edu'), 'https://attendance.example.edu');
  assert.equal(siteOrigin('https://attendance.example.edu:8443'), 'https://attendance.example.edu:8443');
  for (const value of ['', ' https://example.edu', 'http://example.edu', 'https://example.edu/',
    'https://example.edu/about', 'https://example.edu?x=1', 'https://example.edu#x',
    'https://user:password@example.edu', 'https://localhost', 'https://127.0.0.1',
    'https://[::1]', 'https://10.0.0.1', 'https://college.local', 'https://college.internal',
    'https://EXAMPLE.edu', 'https://example.edu:443']) {
    assert.throws(() => siteOrigin(value), /SITE_ORIGIN/, value);
  }
});

test('discovery only lists public pages and never infers a host', async () => {
  const { publicSitemap, publicRobots, publicMetadata, serializeJsonLd } = await import('../src/lib/public-discovery.ts');
  assert.deepEqual(publicSitemap(undefined), []);
  assert.equal(publicRobots(undefined).sitemap, undefined);
  assert.equal(publicMetadata('/', 'Attendance', 'QR attendance', undefined).alternates, undefined);
  const origin = 'https://attendance.example.edu';
  assert.deepEqual(publicSitemap(origin), [{ url: origin + '/' }, { url: origin + '/about' }]);
  assert.equal(publicRobots(origin).sitemap, origin + '/sitemap.xml');
  assert.equal(publicMetadata('/about', 'About', 'QR attendance', origin).alternates.canonical, origin + '/about');
  const payload = { text: '</script><script>alert(1)</script>' };
  const serialized = serializeJsonLd(payload);
  assert.equal(serialized.includes('<'), false);
  assert.deepEqual(JSON.parse(serialized), payload);
});

test('only a configured public origin adds the static social image', async () => {
  const { publicMetadata } = await import('../src/lib/public-discovery.ts');
  const origin = 'https://attendance.example.edu';
  const image = {
    url: origin + '/social-preview', width: 1200, height: 630,
    alt: 'Smart Attendance: rotating QR attendance, teacher reports and attendance forecasts for teachers and students.',
  };
  for (const path of ['/', '/about']) {
    const configured = publicMetadata(path, 'Smart Attendance', 'Lecture attendance', origin);
    assert.deepEqual(configured.openGraph.images, [image]);
    assert.deepEqual(configured.twitter.images, [image]);
    assert.equal(configured.twitter.card, 'summary_large_image');
    const unset = publicMetadata(path, 'Smart Attendance', 'Lecture attendance', undefined);
    assert.equal(unset.openGraph.images, undefined);
    assert.equal(unset.twitter.images, undefined);
    assert.equal(unset.twitter.card, 'summary');
  }
});
