import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { Attendance, User } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';

describe('audited teacher attendance overrides', { concurrency: false }, () => {
  const f = fixtures({ overrides: true });
  const audits = () => mongoose.connection.collection('attendanceaudits');
  const lecture = changes => f.lecture({ status: 'completed', rosterFrozenAt: new Date(),
    roster: [f.student, f.otherStudent].map(student => ({ studentId: student._id, name: student.name,
      employeeId: student.employeeId, email: student.email })), ...changes });
  const path = (l, student = f.student) => `/api/attendance/lecture/${l._id}/student/${student._id}/override`;
  const update = (l, body, user = f.teacher, student = f.student) => f.request(path(l, student), { user, method: 'PUT', body });
  const input = (changes = {}) => ({ status: 'present', reason: 'Teacher verified attendance; student had no phone.', expectedRevision: null, ...changes });
  const scanRow = l => Attendance.create({ studentId: f.student._id, studentName: f.student.name,
    studentEmployeeId: f.student.employeeId, lectureId: l._id, lectureName: l.lectureName, class: l.class,
    section: l.section, teacherId: l.teacherId, teacherName: l.teacherName, status: 'present',
    qrSessionId: randomUUID(), qrProtocol: 'hmac-v1', qrSlot: 10, qrKeyId: 'fixture_a',
    acceptedAt: new Date(), source: 'QR_SCAN' });

  test('teacher can mark an eligible absent student without a QR and creates an atomic audit', async () => {
    const l = await lecture();
    const result = await update(l, input());
    assert.equal(result.status, 200);
    assert.equal(result.body.data.attendance.source, 'TEACHER_OVERRIDE');
    assert.equal(result.body.data.attendance.revision, 1);
    const row = await Attendance.findOne();
    assert.equal(row.qrSessionId, undefined);
    assert.equal(row.acceptedAt, undefined);
    const audit = await audits().findOne();
    assert.equal(audit.actorId.toString(), f.teacher.id);
    assert.equal(audit.studentId.toString(), f.student.id);
    assert.equal(audit.before, null);
    assert.equal(audit.after.status, 'present');
    assert.equal(audit.after.revision, 1);
    assert.equal(audit.reason, input().reason);
    assert.match(audit.requestId, /^[0-9a-f-]{36}$/);
    assert.ok(audit.createdAt instanceof Date);
    assert.equal(await Attendance.countDocuments(), 1);
    const roster = await f.request(`/api/attendance/lecture/${l._id}`);
    assert.equal(roster.body.data.attendance[0].boundaryReview, 'not_applicable');
  });

  test('ObjectId letter case preserves frozen eligibility, one attendance identity and reviewed revisions', async () => {
    const studentId = 'abcdefabcdefabcdefabcdef';
    const upper = { _id: studentId.toUpperCase() }, lower = { _id: studentId };
    const mixed = { _id: 'aBcDeFaBcDeFaBcDeFaBcDeF' };
    const l = await lecture({ roster: [{ studentId: new mongoose.Types.ObjectId(studentId),
      name: 'Synthetic Historical Student', employeeId: 'S-CASE', email: 'case@example.com' }] });
    const first = await update(l, input(), f.teacher, upper);
    assert.equal(first.status, 200);
    const attendanceId = first.body.data.attendance.id;
    assert.equal(first.body.data.attendance.revision, 1);
    for (const [target, status, expectedRevision] of [[lower, 'late', 1], [mixed, 'absent', 2]]) {
      const result = await update(l, input({ status, expectedRevision }), f.teacher, target);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.attendance.id, attendanceId);
      assert.equal(result.body.data.attendance.revision, expectedRevision + 1);
    }
    assert.equal((await update(l, input({ expectedRevision: 2 }), f.teacher, upper)).status, 409);
    assert.equal((await update(l, input({ expectedRevision: 3 }), f.otherTeacher, mixed)).status, 403);
    assert.equal((await update(l, input(), f.teacher, { _id: 'FEDCBAFEDCBAFEDCBAFEDCBA' })).status, 403);
    assert.equal((await update(l, input(), f.teacher, { _id: 'invalid-object-id' })).status, 400);
    assert.equal(await Attendance.countDocuments(), 1);
    const stored = await Attendance.findById(attendanceId);
    assert.equal(stored.studentId.toString(), studentId);
    assert.equal(stored.status, 'absent');
    assert.equal(stored.revision, 3);
    assert.equal((await l.constructor.findById(l._id)).attendanceRevision, 3);
    const entries = await audits().find({}).sort({ 'after.revision': 1 }).toArray();
    assert.equal(entries.length, 3);
    assert.deepEqual(entries.map(entry => entry.after.revision), [1, 2, 3]);
    assert.deepEqual(entries.map(entry => entry.before?.revision ?? null), [null, 1, 2]);
    for (const entry of entries) {
      assert.equal(entry.attendanceId.toString(), attendanceId);
      assert.equal(entry.studentId.toString(), studentId);
      assert.equal(entry.actorId.toString(), f.teacher.id);
    }
  });

  test('correction preserves scan evidence and updates the current student report and planner', async () => {
    const l = await lecture();
    const original = await scanRow(l);
    const result = await update(l, input({ status: 'absent', expectedRevision: 0 }));
    assert.equal(result.status, 200);
    const stored = await Attendance.findById(original._id);
    assert.equal(stored.source, 'QR_SCAN');
    assert.equal(stored.qrSessionId, original.qrSessionId);
    assert.equal(stored.acceptedAt.getTime(), original.acceptedAt.getTime());
    assert.equal(stored.qrSlot, 10);
    assert.equal(stored.status, 'absent');
    assert.equal(stored.markedBy, 'TEACHER_OVERRIDE');
    assert.ok(stored.lastCorrectedAt instanceof Date);
    const history = await f.request('/api/attendance/student', { user: f.student });
    assert.equal(history.body.data.statistics.absentClasses, 1);
    assert.ok(history.body.data.attendance[0].lastCorrectedAt);
    const forecast = await f.request('/api/attendance/planner?targetPercent=75', { user: f.student });
    assert.equal(forecast.body.data.forecast.recoveryClasses, 3);
    const audit = await audits().findOne();
    assert.equal(audit.before.status, 'present');
    assert.equal(audit.before.revision, 0);
    assert.equal(audit.after.status, 'absent');
  });

  test('foreign teachers, students and students outside the frozen roster cannot override', async () => {
    const l = await lecture();
    assert.equal((await update(l, input(), f.otherTeacher)).status, 403);
    assert.equal((await update(l, input(), f.student)).status, 403);
    assert.equal((await update(l, input(), f.teacher, f.foreignStudent)).status, 403);
    assert.equal(await Attendance.countDocuments(), 0);
    assert.equal(await audits().countDocuments(), 0);
  });

  test('current class movement cannot rewrite frozen eligibility for an accommodation', async () => {
    const l = await lecture();
    await User.updateOne({ _id: f.student._id }, { section: 'B' });
    try { assert.equal((await update(l, input())).status, 200); }
    finally { await User.updateOne({ _id: f.student._id }, { section: 'A' }); }
  });

  test('missing/invalid reasons, versions and protected fields cause no partial writes', async () => {
    const l = await lecture();
    for (const body of [input({ reason: '' }), input({ reason: '   ' }), input({ reason: 'x'.repeat(1001) }),
      input({ status: 'excused' }), input({ expectedRevision: -1 }), input({ expectedRevision: '0' }),
      { status: 'present', reason: 'Valid reason' }, input({ teacherId: f.otherTeacher.id }),
      input({ reason: { $ne: null } })]) assert.equal((await update(l, body)).status, 400);
    assert.equal(await Attendance.countDocuments(), 0);
    assert.equal(await audits().countDocuments(), 0);
  });

  test('parallel corrections with the same reviewed version produce one success and one conflict', async () => {
    const l = await lecture();
    await scanRow(l);
    const results = await Promise.all([update(l, input({ status: 'late', expectedRevision: 0 })),
      update(l, input({ status: 'absent', expectedRevision: 0 }))]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
    assert.equal(await audits().countDocuments(), 1);
    assert.equal((await Attendance.findOne()).revision, 1);
    assert.equal((await update(l, input({ expectedRevision: null }))).status, 409);
  });

  test('parallel first manual marks create one natural-key row and audit', async () => {
    const l = await lecture();
    const results = await Promise.all([update(l, input()), update(l, input({ status: 'late' }))]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
    assert.equal(await audits().countDocuments(), 1);
    assert.equal(await Attendance.countDocuments(), 1);
  });

  test('legacy records without a revision can be corrected once without replacing their QR evidence', async () => {
    const l = await lecture();
    const original = await scanRow(l);
    await Attendance.collection.updateOne({ _id: original._id }, { $unset: { revision: '' } });
    assert.equal((await update(l, input({ status: 'late', expectedRevision: 0 }))).status, 200);
    assert.equal((await Attendance.findOne()).revision, 1);
    assert.equal((await Attendance.findOne()).qrSessionId, original.qrSessionId);
    assert.equal((await update(l, input({ expectedRevision: 0 }))).status, 409);
  });

  test('deletion racing a correction never leaves an unaudited or post-deletion change', async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const l = await lecture();
      const original = await scanRow(l);
      const [correction, deletion] = await Promise.all([
        update(l, input({ status: 'absent', expectedRevision: 0 })),
        f.request(`/api/lectures/${l._id}`, { method: 'DELETE' }),
      ]);
      assert.equal(deletion.status, 200);
      assert.ok([200, 409].includes(correction.status));
      const stored = await Attendance.findById(original._id);
      assert.equal(stored.status, correction.status === 200 ? 'absent' : 'present');
      assert.equal(await audits().countDocuments({ lectureId: l._id }), correction.status === 200 ? 1 : 0);
      assert.equal((await update(l, input({ status: 'late', expectedRevision: stored.revision }))).status, 409);
    }
  });

  test('audit insertion failure rolls back the attendance change', async t => {
    t.mock.method(console, 'error', () => {});
    const l = await lecture();
    await scanRow(l);
    await mongoose.connection.db.command({ collMod: 'attendanceaudits', validator: { reason: { $eq: 'impossible-fixture' } }, validationLevel: 'strict' });
    try {
      assert.equal((await update(l, input({ status: 'absent', expectedRevision: 0 }))).status, 500);
      assert.equal((await Attendance.findOne()).status, 'present');
      assert.equal((await Attendance.findOne()).revision, 0);
      assert.equal(await audits().countDocuments(), 0);
    } finally { await mongoose.connection.db.command({ collMod: 'attendanceaudits', validator: {} }); }
  });

  test('owner audit reads are bounded and foreign/student access or HTTP edits are denied', async () => {
    const l = await lecture();
    await update(l, input());
    await update(l, input({ status: 'late', reason: 'Arrival time confirmed', expectedRevision: 1 }));
    const url = `/api/attendance/lecture/${l._id}/student/${f.student._id}/audit`;
    const result = await f.request(url + '?limit=1');
    assert.equal(result.status, 200);
    assert.equal(result.body.data.entries.length, 1);
    assert.equal(result.body.data.pagination.total, 2);
    assert.equal((await f.request(url, { user: f.otherTeacher })).status, 403);
    assert.equal((await f.request(url, { user: f.student })).status, 403);
    assert.equal((await f.request(url, { method: 'DELETE' })).status, 404);
    assert.equal(await audits().countDocuments(), 2);
  });

  test('feature hiding blocks writes but keeps corrections and audit reads intact', async () => {
    const l = await lecture();
    await update(l, input());
    f.app.locals.features.attendanceOverrides = false;
    try {
      assert.equal((await update(l, input({ status: 'absent', expectedRevision: 1 }))).status, 404);
      const audit = await f.request(`/api/attendance/lecture/${l._id}/student/${f.student._id}/audit`);
      assert.equal(audit.status, 200);
      assert.equal((await Attendance.findOne()).status, 'present');
    } finally { f.app.locals.features.attendanceOverrides = true; }
  });

  test('unsnapshotted, scheduled, cancelled or deleted lectures are not editable', async () => {
    for (const changes of [{ rosterFrozenAt: undefined, roster: undefined }, { status: 'scheduled' },
      { status: 'cancelled' }, { deletedAt: new Date() }]) {
      assert.equal((await update(await lecture(changes), input())).status, 409);
    }
    assert.equal(await Attendance.countDocuments(), 0);
  });
});
