// Manual native integration: npm run perf:test-fixtures (never part of npm test).
import './isolate.js';
import assert from 'node:assert/strict';
import { createOwnedDatabase, seedFixtures, reconcile } from './fixtures.js';
import { baselineVolume, assertBaselineSpace } from './volume.js';
import { seedVolumeFixtures } from './fixtures.js';
import { auditDatabase } from '../audit-data.js';
import { User, Lecture, Attendance } from '../../src/models/index.js';

let owned, interrupted = false;
const interrupt = () => { interrupted = true; };
process.on('SIGINT', interrupt); process.on('SIGTERM', interrupt);
try {
  owned = await createOwnedDatabase();
  await assert.rejects(() => seedFixtures({ db: owned.db }, { classes: 1, students: 2 }));
  await assert.rejects(() => seedFixtures(owned, { classes: 20, students: 200 }));
  await assert.rejects(() => seedFixtures(owned, { classes: 1, students: 201 }));
  const fixture = await seedFixtures(owned, { classes: 1, students: 2 });
  assert.ok(Number.isSafeInteger(owned.mongoPid) && owned.mongoPid > 0);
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
  await owned.close(); owned = await createOwnedDatabase();
  assert.throws(() => assertBaselineSpace({ bavail: 1, bsize: 4096 }));
  assert.equal(assertBaselineSpace({ bavail: 6 * 1024 * 1024, bsize: 1024 }), 6 * 1024 ** 3);
  await assert.rejects(() => seedVolumeFixtures({ db: owned.db }, {}, baselineVolume));
  const miniature = await seedFixtures(owned, { classes: 2, students: 3 });
  await assert.rejects(() => seedVolumeFixtures(owned, miniature, { ...baselineVolume, users: 1 }));
  const volume = await seedVolumeFixtures(owned, miniature,
    { users: 48, lectures: 424, attendances: 600, archiveCohorts: 4, archiveStudents: 10 });
  assert.deepEqual(volume.counts, { users: 48, lectures: 424, attendances: 600 });
  assert.equal(volume.historyDays, 3);
  const earliest = await owned.db.collection('lectures').find({}).sort({ date: 1 }).limit(1).next();
  assert.equal(volume.historyDays, Math.ceil((volume.groups[0].lecture.date - earliest.date) / 86400000));
  assert.equal(volume.definition.dateWindowDays, volume.historyDays);
  assert.equal(volume.referenceAudit.full, true);
  assert.equal(volume.referenceAudit.invalidAttendance, 0);
  assert.equal(volume.referenceAudit.invalidLectures, 0);
  assert.equal(await owned.db.collection('users').countDocuments({ role: 'teacher' }), 2);
  for (const group of volume.groups) assert.equal(await owned.db.collection('users').countDocuments({
    role: 'student', class: group.lecture.class, section: group.lecture.section, department: group.lecture.department }), 3);
  for (const Model of [User, Lecture, Attendance]) {
    const sample = await owned.db.collection(Model.collection.name).findOne({});
    await assert.doesNotReject(() => Model.hydrate(sample).validate());
  }
  const audit = await auditDatabase(owned.db);
  assert.equal(audit.indexes.lectureIdentityUnique, true);
  for (const key of ['duplicateLectureIdentityGroups', 'invalidLectureIdentities', 'missingLectureIdentityDays', 'invalidLectureIdentityDays'])
    assert.equal(audit.findings[key], 0, key);
  const rawLecture = await owned.db.collection('lectures').findOne({});
  const { _id: lectureId, ...copy } = rawLecture;
  await assert.rejects(() => owned.db.collection('lectures').insertOne(copy), error => error.code === 11000);
  const history = await owned.db.collection('attendances').findOne({});
  await assert.rejects(() => owned.db.collection('attendances').insertOne({ ...history, _id: undefined }), error => error.code === 11000);
  console.log('Owned/default/miniature-volume/count/space/full-reference/unique checks passed');
} finally {
  if (owned) await owned.close();
  process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt);
  if (interrupted) process.exitCode = 1;
}
