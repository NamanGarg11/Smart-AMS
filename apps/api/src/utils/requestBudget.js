import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';

const context = new AsyncLocalStorage();
const timeoutError = () => Object.assign(new Error('Request expired. Check the result before retrying'), {
  code: 'REQUEST_TIMEOUT', status: 504,
});

export function checkRequestBudget() {
  const state = context.getStore();
  if (!state) return Infinity; // Maintenance scripts and fixture setup have no HTTP budget.
  if (state.closed || state.expired || performance.now() >= state.deadline) throw timeoutError();
  return Math.max(1, Math.floor(state.deadline - performance.now()));
}

export function requestBudget(milliseconds) {
  return (req, res, next) => {
    const state = { deadline: performance.now() + milliseconds, closed: false, expired: false };
    const json = res.json;
    const expire = () => {
      if (state.expired || state.closed || res.writableEnded) return;
      state.expired = true;
      if (res.headersSent) return res.destroy();
      // No success cookie or other late state may accompany an uncertain result.
      res.removeHeader('Set-Cookie');
      res.set({ 'Cache-Control': 'no-store', Connection: 'close' }).status(504);
      json.call(res, { success: false, code: 'REQUEST_TIMEOUT', requestId: req.id,
        message: 'Request timed out. Check the result before retrying' });
    };
    // Controllers may finish after an in-flight operation settles. Suppress their
    // late JSON response; model/transaction fences prevent subsequent DB dispatch.
    res.json = function (body) {
      if (state.closed || state.expired || this.writableEnded) return this;
      if (performance.now() >= state.deadline) { expire(); return this; }
      return json.call(this, body);
    };
    const timer = setTimeout(expire, milliseconds);
    timer.unref();
    const close = () => { state.closed = true; clearTimeout(timer); };
    res.once('finish', close);
    res.once('close', close);
    context.run(state, next);
  };
}

export function requestBudgetPlugin(schema) {
  const guard = function () { checkRequestBudget(); };
  schema.pre('save', guard);
  schema.pre('insertMany', guard);
  schema.pre('bulkWrite', guard);
  schema.pre(/^(find|count|distinct|update|delete|replace)/, guard);
  schema.pre('aggregate', guard);
}
