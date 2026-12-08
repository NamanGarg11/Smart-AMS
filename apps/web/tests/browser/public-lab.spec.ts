import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

// Lab regression guard, not field Core Web Vitals or INP. Keep this serial and
// run on an otherwise idle host; browser/backend suites distort CPU timings.
for (const path of ['/', '/about']) test(`production mobile lab ${path}`, async ({ browser }) => {
  test.skip(process.env.PLAYWRIGHT_SERVER_MODE !== 'production', 'Lab timings require an explicit production build/start.');
  test.setTimeout(90000);
  const samples = [];
  const conditions = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, cpuSlowdown: 4,
    latencyMs: 150, downloadBytesPerSecond: 200000, uploadBytesPerSecond: 93750,
    cache: 'disabled; fresh browser context per sample', sampleWindow: '5 seconds after load', samples: 3,
    tbtDefinition: 'sum of max(long-task duration - 50ms, 0) after FCP through sample end; lab window, not Lighthouse TBT',
    clsDefinition: 'maximum session-window score (1s gap / 5s window), excluding recent input',
    browserVersion: browser.version(), transport: 'HTTP loopback to production Next; simulated mobile network; no field traffic' };
  for (let sample = 0; sample < conditions.samples; sample++) {
    const context = await browser.newContext({ viewport: conditions.viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: conditions.latencyMs,
        downloadThroughput: conditions.downloadBytesPerSecond, uploadThroughput: conditions.uploadBytesPerSecond, connectionType: 'cellular4g' });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: conditions.cpuSlowdown });
      await page.addInitScript(() => {
        const metrics = { lcp: null as number | null, shifts: [] as { startTime: number; value: number }[], tasks: [] as { startTime: number; duration: number }[] };
        Object.assign(window, { publicLabMetrics: metrics });
        new PerformanceObserver(list => { for (const entry of list.getEntries()) metrics.lcp = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver(list => { for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
          if (!shift.hadRecentInput) metrics.shifts.push({ startTime: shift.startTime, value: shift.value });
        } }).observe({ type: 'layout-shift', buffered: true });
        new PerformanceObserver(list => { for (const entry of list.getEntries()) metrics.tasks.push({ startTime: entry.startTime, duration: entry.duration }); }).observe({ type: 'longtask', buffered: true });
      });
      const response = await page.goto(path, { waitUntil: 'load' });
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForTimeout(5000);
      samples.push(await page.evaluate(() => {
        const metrics = (window as typeof window & { publicLabMetrics: { lcp: number | null; shifts: { startTime: number; value: number }[]; tasks: { startTime: number; duration: number }[] } }).publicLabMetrics;
        const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
        let cls = 0, windowScore = 0, windowStart = 0, previousShift = 0;
        for (const shift of metrics.shifts) {
          if (shift.startTime - previousShift > 1000 || shift.startTime - windowStart > 5000) { windowStart = shift.startTime; windowScore = 0; }
          windowScore += shift.value; previousShift = shift.startTime; cls = Math.max(cls, windowScore);
        }
        const resources = performance.getEntriesByType('resource').map(entry => {
          const resource = entry as PerformanceResourceTiming;
          return { name: new URL(resource.name).pathname, type: resource.initiatorType, transferBytes: resource.transferSize,
            encodedBytes: resource.encodedBodySize, decodedBytes: resource.decodedBodySize, durationMs: resource.duration };
        });
        const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
        return { lcpMs: metrics.lcp, fcpMs: fcp, cls, tbtMs: fcp === null ? null : metrics.tasks.filter(task => task.startTime >= fcp).reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0),
          navigationTransferBytes: navigation.transferSize, totalTransferBytes: navigation.transferSize + resources.reduce((sum, resource) => sum + resource.transferBytes, 0),
          measuredThroughMs: performance.now(), resources, supportedEntryTypes: PerformanceObserver.supportedEntryTypes };
      }));
    } finally { await context.close(); }
  }
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const budgets = { medianLcpMs: 4000, maximumCls: 0.1, medianTbtMs: 600, maximumTransferBytes: 1000000 };
  const artifact = test.info().outputPath('public-mobile-lab.json');
  await writeFile(artifact, JSON.stringify({ path, conditions, budgets, samples }, null, 2));
  await test.info().attach('public-mobile-lab', { path: artifact, contentType: 'application/json' });
  for (const sample of samples) {
    expect(sample.supportedEntryTypes).toEqual(expect.arrayContaining(['largest-contentful-paint', 'layout-shift', 'longtask']));
    expect(sample.lcpMs, 'LCP must be observed, never substitute zero').not.toBeNull();
    expect(sample.lcpMs!).toBeGreaterThan(0);
    expect(sample.fcpMs, 'FCP must be observed to define the blocking window').not.toBeNull();
    expect(sample.navigationTransferBytes, 'document transfer must be measured').toBeGreaterThan(0);
    expect(sample.resources.filter(resource => resource.type === 'script').length).toBeGreaterThan(0);
    expect(sample.cls).toBeLessThanOrEqual(budgets.maximumCls);
    expect(sample.totalTransferBytes).toBeLessThanOrEqual(budgets.maximumTransferBytes);
  }
  expect(median(samples.map(sample => sample.lcpMs!))).toBeLessThanOrEqual(budgets.medianLcpMs);
  expect(median(samples.map(sample => sample.tbtMs!))).toBeLessThanOrEqual(budgets.medianTbtMs);
});
