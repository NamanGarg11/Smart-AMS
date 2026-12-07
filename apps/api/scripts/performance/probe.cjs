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
// Harness preload only: observe the installed driver's event-provided checkout duration,
// avoiding ambiguous FIFO pairing of concurrent checkout-start events.
const mongoose = require('mongoose');
const checkedClients = new WeakSet();
const pool = { successful: 0, failed: 0, durationsMeasured: 0, durationUnavailable: 0, totalMs: 0, maxMs: 0 };
const connect = mongoose.mongo.MongoClient.prototype.connect;
mongoose.mongo.MongoClient.prototype.connect = function (...args) {
  if (!checkedClients.has(this)) {
    checkedClients.add(this);
    for (const [event, field] of [['connectionCheckedOut', 'successful'], ['connectionCheckOutFailed', 'failed']]) {
      this.on(event, item => { pool[field]++; if (Number.isFinite(item.durationMS)) {
        pool.durationsMeasured++; pool.totalMs += item.durationMS; pool.maxMs = Math.max(pool.maxMs, item.durationMS);
      } else pool.durationUnavailable++; });
    }
  }
  return connect.apply(this, args);
};
const quota = { operations: 0, totalMs: 0, maxMs: 0, failures: 0 };
const queryExec = mongoose.Query.prototype.exec;
mongoose.Query.prototype.exec = async function (...args) {
  if (this.model?.modelName !== 'RequestCounter') return queryExec.apply(this, args);
  const start = process.hrtime.bigint(); quota.operations++;
  try { return await queryExec.apply(this, args); }
  catch (error) { quota.failures++; throw error; }
  finally { const ms = Number(process.hrtime.bigint() - start) / 1e6; quota.totalMs += ms; quota.maxMs = Math.max(quota.maxMs, ms); }
};
setInterval(() => { if (process.connected) process.send({ kind: 'instrumentation', pool: { ...pool }, quota: { ...quota } }); }, 1000).unref();
