// Harness-only IPC; no application route, credentials, request fields or logs.
// Node documents monitorEventLoopDelay nanoseconds and process.cpuUsage microseconds:
// https://nodejs.org/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions
// https://nodejs.org/api/process.html#processcpuusagepreviousvalue
const { monitorEventLoopDelay } = require('node:perf_hooks');
const { Server } = require('node:net');
const delay = monitorEventLoopDelay({ resolution: 20 });
delay.enable();
const original = Server.prototype.listen;
Server.prototype.listen = function (...args) {
  this.once('listening', () => process.send?.({ kind: 'ready', pid: process.pid, port: this.address().port }));
  return original.apply(this, args);
};
const sample = () => {
  if (process.connected) process.send({ kind: 'resources', pid: process.pid, cpu: process.cpuUsage(),
    rssBytes: process.memoryUsage().rss, eventLoopP95Ms: delay.percentile(95) / 1e6, eventLoopMaxMs: delay.max / 1e6 });
  delay.reset();
};
setInterval(sample, 1000).unref();
process.on('SIGTERM', sample);
