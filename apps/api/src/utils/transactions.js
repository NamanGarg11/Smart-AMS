import { performance } from 'node:perf_hooks';
import { DATABASE_MAX_TIME_MS } from '../config/database.js';
import { checkRequestBudget } from './requestBudget.js';

const outcomes = {
  TRANSACTION_BUSY: { status: 503, message: 'Transaction is busy. Reload and review before retrying' },
  TRANSACTION_TIMEOUT: { status: 504, message: 'Transaction outcome could not be confirmed in time. Check the result before retrying' },
  TRANSACTION_UNCERTAIN: { status: 503, message: 'Transaction outcome could not be confirmed in time. Check the result before retrying' },
};
const failure = code => Object.assign(new Error(outcomes[code].message), { code, status: outcomes[code].status });
export function sendTransactionFailure(res, error) {
  if (!Object.hasOwn(outcomes, error?.code)) return false;
  const { status, message } = outcomes[error.code];
  res.status(status).json({ success: false, code: error.code, message });
  return true;
}
const labelled = (error, label) => error?.hasErrorLabel?.(label) === true;
const commitExpired = error => error.code === 50 || error.writeConcernError?.code === 50 ||
  error.result?.writeConcernError?.code === 50;

// Callbacks must load/create their documents inside each attempt and pass the
// supplied session to every operation. Do not retain mutable documents or send
// responses/external effects from a callback that may be retried.
export async function runTransaction(connection, callback, { budgetMs = 8000 } = {}) {
  if (!Number.isInteger(budgetMs) || budgetMs < 1 || budgetMs > 8000) throw new Error('Invalid transaction budget');
  const deadline = performance.now() + budgetMs;
  const check = (uncertain = false) => {
    checkRequestBudget();
    if (performance.now() >= deadline) throw failure(uncertain ? 'TRANSACTION_UNCERTAIN' : 'TRANSACTION_TIMEOUT');
  };
  const session = await connection.startSession();
  const abort = async () => { if (session.inTransaction()) await session.abortTransaction().catch(() => {}); };
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      check();
      session.startTransaction({ maxCommitTimeMS: Math.max(1, Math.min(DATABASE_MAX_TIME_MS,
        Math.floor(deadline - performance.now()))) });
      let result;
      try {
        result = await callback(session);
        check();
      } catch (error) {
        await abort();
        if (!labelled(error, 'TransientTransactionError')) throw error;
        if (attempt === 2) throw failure('TRANSACTION_BUSY');
        continue;
      }
      let uncertain = false;
      for (let commit = 0; commit < 2; commit++) {
        check(commit > 0);
        try {
          await session.commitTransaction();
          return result;
        } catch (error) {
          if (commitExpired(error)) throw error;
          // An uncertain commit must never restart the transaction body.
          if (labelled(error, 'UnknownTransactionCommitResult')) {
            uncertain = true;
            if (commit === 1) throw failure('TRANSACTION_UNCERTAIN');
            continue;
          }
          if (uncertain) throw failure('TRANSACTION_UNCERTAIN');
          if (!labelled(error, 'TransientTransactionError')) throw error;
          if (attempt === 2) throw failure('TRANSACTION_BUSY');
          break;
        }
      }
    }
  } finally {
    await abort();
    await session.endSession().catch(() => {});
  }
}
