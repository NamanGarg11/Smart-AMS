// Manual native integration: npm run perf:test-fixtures (never part of npm test).
import './isolate.js';
import assert from 'node:assert/strict';
import { createOwnedDatabase, seedFixtures, reconcile } from './fixtures.js';
import { User } from '../../src/models/index.js';

let owned, interrupted = false;
const interrupt = () => { interrupted = true; };
process.on('SIGINT', interrupt); process.on('SIGTERM', interrupt);
try {
  owned = await createOwnedDatabase();
  await assert.rejects(() => seedFixtures({ db: owned.db }, { classes: 1, students: 2 }));
  const fixture = await seedFixtures(owned, { classes: 1, students: 2 });
  const user = await owned.db.collection('users').findOne({ _id: fixture.groups[0].students[0]._id });
  await assert.doesNotReject(() => User.hydrate(user).validate());
  assert.equal(user.isActive, true);
  assert.equal(user.sessionVersion, 0);
  assert.equal(await User.hydrate(user).comparePassword(fixture.password), true);
  assert.equal(await owned.db.collection('lectures').countDocuments(), 3);
  assert.equal(await owned.db.collection('attendances').countDocuments(), 3);
  await assert.rejects(() => seedFixtures(owned, { classes: 1, students: 2 }));
  const student = fixture.groups[0].students[0];
  const lecture = fixture.groups[0].lecture;
  await owned.db.collection('attendances').insertOne({ studentId: student._id, lectureId: lecture._id });
  const row = await owned.db.collection('attendances').findOne({ studentId: student._id, lectureId: lecture._id });
  const result = await reconcile(owned, [{ student, lecture, status: 200, responseId: row._id.toString() },
    { student: fixture.groups[0].students[1], lecture, timeout: true }]);
  assert.deepEqual(result, { expectedDistinct: 2, durableRows: 1, acceptedResponses: 1,
    acceptedMissing: 0, responseIdentityMismatches: 0, duplicateGroups: 0,
    failedOrUncertainCommitted: 0, unattemptedCommitted: 0 });
  await assert.rejects(() => owned.db.collection('attendances').insertOne({ studentId: student._id, lectureId: lecture._id }),
    error => error.code === 11000);
  const uncertain = await reconcile(owned, [{ student, lecture, timeout: true }]);
  assert.equal(uncertain.failedOrUncertainCommitted, 1);
  const unattempted = await reconcile(owned, [{ student, lecture }]);
  assert.equal(unattempted.failedOrUncertainCommitted, 0);
  assert.equal(unattempted.unattemptedCommitted, 1);
  const mismatched = await reconcile(owned, [{ student, lecture, status: 200, responseId: 'wrong' }]);
  assert.equal(mismatched.responseIdentityMismatches, 1);
  console.log('Owned fixture/default-password/unique-reference/reconciliation checks passed');
} finally {
  if (owned) await owned.close();
  process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt);
  if (interrupted) process.exitCode = 1;
}
