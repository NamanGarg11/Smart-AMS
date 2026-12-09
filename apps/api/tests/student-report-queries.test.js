import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { Attendance, Lecture } from '../src/models/index.js';
import { studentReport } from '../src/utils/reportQueries.js';
import { fixtures } from './helpers/fixture.js';

const diagnostics = await import('../scripts/performance/student-report-queries.js').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});

test('concurrent count probes are labeled by their predicate rather than arrival order', () => {
  const eligible = [{ $match: { rosterFrozenAt: { $type: 'date' } } }];
  const legacy = [{ $match: { rosterFrozenAt: { $exists: false } } }];
  assert.deepEqual([legacy, eligible].map(diagnostics.countProbeName), ['legacyCount', 'eligibleDenominator']);
  assert.deepEqual([eligible, legacy].map(diagnostics.countProbeName), ['eligibleDenominator', 'legacyCount']);
});

describe('student report projection oracle on real MongoDB', { concurrency: false }, () => {
  const f = fixtures({ readConcern: 'majority' });
  const mark = (lecture, changes = {}) => Attendance.create({ studentId: f.student._id, studentName: f.student.name,
    studentEmployeeId: f.student.employeeId, lectureId: lecture._id, lectureName: lecture.lectureName,
    class: lecture.class, section: lecture.section, teacherId: lecture.teacherId, teacherName: lecture.teacherName,
    qrSessionId: 'synthetic', status: 'present', markedAt: lecture.date, ...changes });
  const capture = async (actor, query) => {
    let pipeline;
    const listener = event => { if (event.commandName === 'aggregate' && event.command.aggregate === 'attendances') pipeline = event.command.pipeline; };
    const client = mongoose.connection.getClient(); client.on('commandStarted', listener);
    try { return { result: await studentReport(actor, f.student, query), pipeline: () => pipeline }; }
    finally { client.off('commandStarted', listener); }
  };

  test('candidate projections preserve nullable/orphan/deleted/legacy history, filters, sort and count while dropping private join payload', async () => {
    assert.equal(typeof diagnostics.historyCandidatePipelines, 'function');
    const roster = Array.from({ length: 50 }, (_, n) => ({ studentId: new mongoose.Types.ObjectId(),
      name: 'Synthetic Historical Identity '.repeat(3), employeeId: `H${n}`, email: `history${n}@example.com` }));
    const base = { status: 'completed', rosterFrozenAt: new Date(), roster: [{ studentId: f.student._id }, ...roster] };
    for (const [n, changes] of [{}, { deletedAt: new Date() }, { rosterFrozenAt: undefined, roster: undefined },
      { status: 'scheduled' }, { subject: 'Math.*', date: new Date('2026-11-27T18:30:00Z') }].entries()) {
      const lecture = await f.lecture({ ...base, ...changes });
      const row = await mark(lecture);
      if (n === 1) await Attendance.collection.updateOne({ _id: row._id }, { $unset: { markedAt: '', markedBy: '', status: '', lastCorrectedAt: '' } });
      if (n === 2) await Attendance.collection.updateOne({ _id: row._id }, { $set: { markedAt: null, markedBy: null, status: null, lastCorrectedAt: null } });
    }
    const orphan = await f.lecture(base); await mark(orphan); await orphan.deleteOne();
    for (const query of [{}, { limit: '1', page: '2' }, { subject: 'Math.*' }, { class: 'BSc', section: 'A' },
      { startDate: '2026-11-28', endDate: '2026-11-28' }]) {
      const captured = await capture(f.student, query), pipeline = diagnostics.originalStudentReportPipelines(f.student, f.student, query).history;
      assert.deepEqual(captured.result, await diagnostics.originalStudentReport(mongoose.connection.db, f.student, f.student, query));
      const expected = await mongoose.connection.db.collection('attendances').aggregate(pipeline).toArray();
      for (const [name, candidate] of Object.entries(diagnostics.historyCandidatePipelines(pipeline))) {
        assert.deepEqual(await mongoose.connection.db.collection('attendances').aggregate(candidate).toArray(), expected, name);
      }
    }
    const variants = diagnostics.historyCandidatePipelines(diagnostics.originalStudentReportPipelines(f.student, f.student).history);
    const bytes = async stages => {
      const facet = stages.findIndex(stage => stage.$facet);
      const [row] = await mongoose.connection.db.collection('attendances').aggregate([...stages.slice(0, facet),
        { $group: { _id: null, bytes: { $sum: { $bsonSize: '$$ROOT' } } } }]).toArray();
      return row.bytes;
    };
    assert.ok(await bytes(variants.postJoin) < await bytes(variants.baseline) / 4);
  });

  test('teacher history ownership uses Attendance while missing-attendance denominator uses Lecture ownership', async () => {
    const base = { status: 'completed', rosterFrozenAt: new Date(), roster: [{ studentId: f.student._id }] };
    const owned = await f.lecture(base), foreign = await f.lecture({ ...base, teacherId: f.otherTeacher._id });
    await mark(owned, { teacherId: f.otherTeacher._id, status: 'late' });
    const selected = await mark(foreign, { teacherId: f.teacher._id });
    await f.lecture(base); // Missing attendance still counts in the denominator.
    const captured = await capture(f.teacher, {});
    assert.equal(captured.result.statistics.totalClasses, 2);
    assert.equal(captured.result.statistics.lateClasses, 1);
    assert.equal(captured.result.statistics.presentClasses, 0);
    assert.equal(captured.result.pagination.total, 1);
    assert.ok(captured.result.attendance[0]._id.equals(selected._id));
    assert.deepEqual(captured.result, await diagnostics.originalStudentReport(mongoose.connection.db, f.teacher, f.student));
    const original = diagnostics.originalStudentReportPipelines(f.teacher, f.student).history;
    const expected = await mongoose.connection.db.collection('attendances').aggregate(original).toArray();
    for (const candidate of Object.values(diagnostics.historyCandidatePipelines(original))) {
      assert.deepEqual(await mongoose.connection.db.collection('attendances').aggregate(candidate).toArray(), expected);
    }
  });

  test('student totals do not perform a correlated attendance lookup per eligible lecture', async () => {
    await f.lecture({ status: 'completed', rosterFrozenAt: new Date(), roster: [{ studentId: f.student._id }] });
    const pipelines = [];
    const client = mongoose.connection.getClient();
    const listener = event => { if (event.commandName === 'aggregate' && event.command.aggregate === 'lectures') pipelines.push(event.command.pipeline); };
    client.on('commandStarted', listener);
    try { assert.equal((await studentReport(f.student, f.student, {})).statistics.totalClasses, 1); }
    finally { client.off('commandStarted', listener); }
    assert.equal(pipelines.some(stages => stages.some(stage => stage.$lookup?.from === 'attendances')), false);
  });

  test('a Stop between denominator and history reads cannot create negative absences', async t => {
    const lecture = await f.lecture();
    const started = await f.request(`/api/lectures/${lecture._id}/start-qr`, { method: 'POST' });
    assert.equal(started.status, 200);
    await mark(lecture);
    let releaseHistory;
    const stopped = new Promise(resolve => { releaseHistory = resolve; });
    const queryExec = mongoose.Query.prototype.exec;
    const aggregateExec = mongoose.Aggregate.prototype.exec;
    let intercepted = false;
    t.mock.method(mongoose.Query.prototype, 'exec', async function (...args) {
      if (!intercepted && this.model.modelName === 'Lecture' && this.op === 'countDocuments' &&
          this.getFilter().rosterFrozenAt?.$type === 'date') {
        intercepted = true;
        const count = await queryExec.apply(this, args);
        try {
          const response = await f.request(`/api/qr/stop/${started.body.data.sessionId}`, { method: 'POST' });
          assert.equal(response.status, 200);
        } finally { releaseHistory(); }
        return count;
      }
      return queryExec.apply(this, args);
    });
    t.mock.method(mongoose.Aggregate.prototype, 'exec', async function (...args) {
      if (this.model()?.modelName === 'Attendance') await stopped;
      return aggregateExec.apply(this, args);
    });
    const report = await studentReport(f.student, f.student, {});
    assert.deepEqual(report.statistics, { totalClasses: 0, presentClasses: 0, lateClasses: 0,
      attendedClasses: 0, absentClasses: 0, attendancePercentage: 0 });
    t.mock.restoreAll();
    assert.equal((await Lecture.findById(lecture._id)).status, 'completed');
    assert.deepEqual((await studentReport(f.student, f.student, {})).statistics,
      { totalClasses: 1, presentClasses: 1, lateClasses: 0, attendedClasses: 1, absentClasses: 0, attendancePercentage: 100 });
  });

  test('a failed report releases its snapshot and a subsequent request can succeed', async t => {
    let session;
    const startSession = mongoose.startSession;
    t.mock.method(mongoose, 'startSession', async function (...args) {
      session = await startSession.apply(this, args);
      return session;
    });
    const failure = Object.assign(new Error('Synthetic query timeout'), { code: 50 });
    t.mock.method(mongoose.Aggregate.prototype, 'exec', async () => { throw failure; });
    await assert.rejects(studentReport(f.student, f.student, {}), error => error === failure);
    assert.equal(session.hasEnded, true);
    t.mock.restoreAll();
    assert.equal((await studentReport(f.student, f.student, {})).statistics.totalClasses, 0);
  });
});
