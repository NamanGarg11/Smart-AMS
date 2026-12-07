import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { fixtures } from './helpers/fixture.js';
import { correctAttendance } from '../src/services/attendanceCorrectionService.js';
import { Attendance } from '../src/models/index.js';
import AttendanceAudit from '../src/models/AttendanceAudit.js';
import { configureFeatures, attendanceOverridesEnabled } from '../src/config/features.js';

const lecture = { _id: 'abcdefabcdefabcdefabcdef', class: 'BSc', section: 'A', status: 'active', rosterFrozenAt: new Date(), deletedAt: null };
test('corrections default off, legacy enable reaches eligible lectures, and lifecycle always gates it', () => {
  assert.equal(attendanceOverridesEnabled(configureFeatures({}), lecture), false);
  assert.equal(configureFeatures({}).teacherInvites, false);
  const features = configureFeatures({ ATTENDANCE_OVERRIDES_ENABLED: 'true' });
  assert.equal(attendanceOverridesEnabled(features, lecture), true);
  for (const changes of [{ status: 'scheduled' }, { status: 'cancelled' }, { deletedAt: new Date() }, { rosterFrozenAt: null }]) {
    assert.equal(attendanceOverridesEnabled(features, { ...lecture, ...changes }), false);
  }
});
test('class/section and lecture canaries intersect and use persisted lecture identity', () => {
  const features = configureFeatures({ ATTENDANCE_OVERRIDES_ENABLED: 'true',
    ATTENDANCE_OVERRIDES_COHORTS: '[{"class":"BSc","section":"A"}]',
    ATTENDANCE_OVERRIDES_LECTURE_IDS: '["ABCDEFABCDEFABCDEFABCDEF"]' });
  assert.equal(attendanceOverridesEnabled(features, lecture), true);
  assert.equal(attendanceOverridesEnabled(features, { ...lecture, section: 'B' }), false);
  assert.equal(attendanceOverridesEnabled(features, { ...lecture, _id: '111111111111111111111111' }), false);
  assert.equal(attendanceOverridesEnabled({ ...features, attendanceOverrides: false }, lecture), false);
  assert.equal(attendanceOverridesEnabled(configureFeatures({ ATTENDANCE_OVERRIDES_ENABLED: 'true', ATTENDANCE_OVERRIDES_COHORTS: '[]' }), lecture), false);
});
test('invalid canary configuration fails startup instead of widening rollout', () => {
  for (const value of ['', '{}', 'null', '["BSc/A"]', '[{"class":"BSc"}]', '[{"class":" BSc","section":"A"}]',
    '[{"class":"BSc","section":"A","extra":true}]', '[{"class":"BSc","section":"A"},{"class":"BSc","section":"A"}]']) {
    assert.throws(() => configureFeatures({ ATTENDANCE_OVERRIDES_COHORTS: value }), /ATTENDANCE_OVERRIDES_COHORTS/);
  }
  for (const value of ['', '{}', 'null', '[12]', '["invalid"]', '["abcdefabcdefabcdefabcdef","ABCDEFABCDEFABCDEFABCDEF"]']) {
    assert.throws(() => configureFeatures({ ATTENDANCE_OVERRIDES_LECTURE_IDS: value }), /ATTENDANCE_OVERRIDES_LECTURE_IDS/);
  }
});

// Native tests exercise the DTO and mutation against the same persisted lecture.
describe('native cohort rollout and rollback', { concurrency: false }, () => {
  const f = fixtures({ overrides: true });
  beforeEach(() => { f.app.locals.features = configureFeatures({ ATTENDANCE_OVERRIDES_ENABLED: 'true',
    ATTENDANCE_OVERRIDES_COHORTS: '[{"class":"BSc","section":"A"}]' }); });
  const correction = { status: 'present', reason: 'Synthetic review', expectedRevision: null };
  const roster = row => `/api/attendance/lecture/${row.id}`;
  const mutation = row => `${roster(row)}/student/${f.student.id}/override`;
  const start = async changes => {
    const row = await f.lecture(changes);
    assert.equal((await f.request(`/api/lectures/${row.id}/start-qr`, { method: 'POST' })).status, 200);
    return row;
  };
  test('outside-canary lectures hide corrections in the roster and reject crafted mutations in HTTP and service', async () => {
    const row = await start({ section: 'B' });
    const report = (await f.request(roster(row))).body;
    assert.equal(report.data.features.attendanceOverridesEnabled, false);
    assert.equal((await f.request(mutation(row), { method: 'PUT', body: correction })).status, 404);
    await assert.rejects(correctAttendance({ actorId: f.teacher._id, lectureId: row._id, studentId: f.foreignStudent._id,
      submittedBody: correction, requestId: 'synthetic-cohort-policy', features: f.app.locals.features }), { status: 404 });
    assert.equal(await Attendance.countDocuments(), 0);
    assert.equal(await AttendanceAudit.countDocuments(), 0);
  });
  test('direct mutation callers must explicitly pass enabled policy', async () => {
    const row = await start();
    await assert.rejects(correctAttendance({ actorId: f.teacher._id, lectureId: row._id, studentId: f.student._id,
      submittedBody: correction, requestId: 'synthetic-cohort-policy' }), { status: 404 });
    assert.equal(await Attendance.countDocuments(), 0);
    assert.equal(await AttendanceAudit.countDocuments(), 0);
  });
  test('ownership and lifecycle checks remain authoritative before cohort policy', async () => {
    const row = await start({ section: 'B' });
    assert.equal((await f.request(mutation(row), { method: 'PUT', body: correction, user: f.otherTeacher })).status, 403);
    const scheduled = await f.lecture({ section: 'B' });
    assert.equal((await f.request(mutation(scheduled), { method: 'PUT', body: correction })).status, 409);
  });
  test('eligible correction remains readable and auditable after rollback disables further changes', async () => {
    const row = await start();
    let report = (await f.request(roster(row))).body;
    assert.equal(report.data.features.attendanceOverridesEnabled, true);
    assert.equal((await f.request(mutation(row), { method: 'PUT', body: correction })).status, 200);
    f.app.locals.features = configureFeatures({});
    report = (await f.request(roster(row))).body;
    assert.equal(report.data.features.attendanceOverridesEnabled, false);
    assert.equal(report.data.attendance.find(entry => entry.student.id === f.student.id).status, 'present');
    assert.equal((await f.request(mutation(row), { method: 'PUT', body: { ...correction, expectedRevision: 1 } })).status, 404);
    const audit = await f.request(`${roster(row)}/student/${f.student.id}/audit`);
    assert.equal(audit.status, 200);
    assert.equal(audit.body.data.entries.length, 1);
    assert.equal(await Attendance.countDocuments(), 1);
    assert.equal(await AttendanceAudit.countDocuments(), 1);
  });
});
