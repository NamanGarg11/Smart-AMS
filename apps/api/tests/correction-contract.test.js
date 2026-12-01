import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import connectDB from '../src/config/database.js';
import { Attendance } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import { operationResponses } from '../scripts/planner-contract.js';

describe('correction and owner audit wire contracts against real HTTP', { concurrency: false }, () => {
  const f = fixtures({ overrides: true, failpoints: true });
  const lecture = changes => f.lecture({ status: 'completed', rosterFrozenAt: new Date(),
    roster: [f.student, f.otherStudent].map(s => ({ studentId: s._id, name: s.name, employeeId: s.employeeId, email: s.email })), ...changes });
  const path = (l, operation = 'override', student = f.student.id) => `/api/attendance/lecture/${l.id}/student/${student}/${operation}`;
  const input = changes => ({ status: 'present', reason: 'Synthetic attendance verified', expectedRevision: null, ...changes });
  const request = async (operation, url, { user = f.teacher, body, raw, headers = {}, privacy = true } = {}) => {
    const client = user && f.clients.get(user.id);
    const response = await fetch(f.url + url, { method: operation === 'correctAttendance' ? 'PUT' : 'GET',
      headers: { ...(client ? { Cookie: client.cookie, Origin: 'http://127.0.0.1:3000', 'X-CSRF-Token': client.csrf } : {}),
        'Content-Type': 'application/json', ...headers }, ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const value = await response.json();
    const validate = operationResponses[operation]?.[response.status];
    assert.ok(validate, `${operation}: undocumented HTTP ${response.status}`);
    assert.equal(validate(value), true, JSON.stringify(validate.errors));
    assert.ok(response.headers.get('x-request-id'));
    if (privacy) { assert.equal(response.headers.get('cache-control'), 'no-store'); assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow'); }
    return { response, body: value };
  };
  const correct = (l, body = input(), options = {}) => request('correctAttendance', path(l), { body, ...options });
  const audit = (l, query = '', options = {}) => request('getAttendanceAudit', path(l, 'audit') + query, options);
  const scan = l => Attendance.create({ studentId: f.student._id, studentName: f.student.name, studentEmployeeId: f.student.employeeId,
    lectureId: l._id, lectureName: l.lectureName, class: l.class, section: l.section, teacherId: l.teacherId,
    teacherName: l.teacherName, source: 'QR_SCAN', qrSessionId: randomUUID(), status: 'present', ipAddress: '192.0.2.1', userAgent: 'synthetic-private' });
  test('manual correction success is documented', async () => {
    assert.equal((await correct(await lecture())).response.status, 200);
  });
  test('owner audit success is documented', async () => {
    assert.equal((await audit(await lecture())).response.status, 200);
  });
  test('manual and QR corrections expose closed responses and authorized audit snapshots atomically', async () => {
    const l = await lecture(); const first = await correct(l, input({ reason: '  Synthetic attendance verified  ' }));
    assert.equal(first.response.status, 200); assert.equal(first.body.data.attendance.source, 'TEACHER_OVERRIDE');
    assert.deepEqual(Object.keys(first.body.data.attendance).sort(), ['id','lastCorrectedAt','revision','source','status']);
    const stored = await Attendance.findOne(); assert.equal(stored.qrSessionId, undefined);
    const history = await audit(l); const entry = history.body.data.entries[0];
    assert.equal(entry.reason, 'Synthetic attendance verified'); assert.equal(entry.actorId, f.teacher.id);
    assert.equal(entry.attendanceId, stored.id); assert.equal(entry.lectureId, l.id); assert.equal(entry.studentId, f.student.id);
    assert.equal(entry.requestId, first.response.headers.get('x-request-id')); assert.equal(entry.before, null);
    assert.equal(entry.after.revision, 1); assert.equal(entry.after.markedBy, 'TEACHER_OVERRIDE');
    assert.equal((await l.constructor.findById(l._id)).attendanceRevision, 1);
    for (const [operation, body, select] of [['correctAttendance', first.body, b => b.data.attendance], ['getAttendanceAudit', history.body, b => b.data.entries[0]]]) {
      for (const key of ['ipAddress','userAgent','qrSessionId','qrKeyId','__v']) {
        const changed = structuredClone(body); select(changed)[key] = 'synthetic-private';
        assert.equal(operationResponses[operation][200](changed), false, key);
      }
    }
    const q = await lecture(); const original = await scan(q);
    const changed = await correct(q, input({ status: 'absent', expectedRevision: 0 }));
    assert.equal(changed.body.data.attendance.source, 'QR_SCAN'); assert.equal(changed.body.data.attendance.revision, 1);
    assert.equal((await Attendance.findById(original._id)).qrSessionId, original.qrSessionId);
    const prior = (await audit(q)).body.data.entries[0].before; assert.equal(prior.status, 'present'); assert.equal(prior.revision, 0);
  });

  test('legacy source omission/null and unversioned rows retain their actual response semantics', async () => {
    for (const source of [undefined, null]) {
      const l = await lecture(); const row = await scan(l);
      await Attendance.collection.updateOne({ _id: row._id }, { $unset: { revision: '', ...(source === undefined ? { source: '' } : {}) }, ...(source === null ? { $set: { source: null } } : {}) });
      const result = await correct(l, input({ expectedRevision: 0 })); assert.equal(result.response.status, 200);
      assert.equal(result.body.data.attendance.source, source); assert.equal(result.body.data.attendance.revision, 1);
    }
    const l = await lecture(); const row = await scan(l);
    await Attendance.collection.updateOne({ _id: row._id }, { $set: { revision: Number.MAX_SAFE_INTEGER } });
    const result = await correct(l, input({ expectedRevision: Number.MAX_SAFE_INTEGER }));
    assert.equal(result.response.status, 200); assert.equal(result.body.data.attendance.revision, Number.MAX_SAFE_INTEGER + 1);
  });

  test('audit pagination orders ties by descending ID and validates but ignores known filters', async () => {
    const l = await lecture(); await correct(l); await correct(l, input({ status: 'late', expectedRevision: 1 }));
    const collection = mongoose.connection.collection('attendanceaudits'); const timestamp = new Date('2026-11-28T10:00:00Z');
    await collection.updateMany({}, { $set: { createdAt: timestamp } });
    const expected = await collection.find({}).sort({ _id: -1 }).toArray();
    const query = '?limit=1&subject=not-the-subject&class=other&section=other&startDate=2020-01-01&endDate=2020-01-02&unknown=ignored';
    const first = await audit(l, query); const second = await audit(l, query + '&page=2');
    assert.equal(first.body.data.entries[0]._id, expected[0]._id.toString()); assert.equal(second.body.data.entries[0]._id, expected[1]._id.toString());
    assert.deepEqual(second.body.data.pagination, { current: 2, pages: 2, total: 2 });
    assert.equal((await audit(l, '?page=100000&limit=100')).body.data.entries.length, 0);
    for (const query of ['?page=0','?page=01','?page=100001','?limit=101','?limit=','?page=1&page=2','?page=%2B1','?page=1.5',
      '?startDate=2026-02-30','?startDate=2025-01-02&endDate=2025-01-01','?startDate=2024-01-01&endDate=2025-01-02','?subject=a&subject=b','?subject=' + 'x'.repeat(101), '?subject=' + encodeURIComponent('😀'.repeat(51))]) {
      assert.equal((await audit(l, query)).response.status, 400);
    }
  });

  test('native historical audit snapshots permit missing/null marks, before and createdAt', async () => {
    const l = await lecture(); await correct(l);
    const collection = mongoose.connection.collection('attendanceaudits');
    await collection.updateOne({}, { $unset: { before: '', createdAt: '', 'after.markedAt': '', 'after.markedBy': '' } });
    let entry = (await audit(l)).body.data.entries[0];
    assert.equal('before' in entry, false); assert.equal('createdAt' in entry, false); assert.equal('markedAt' in entry.after, false);
    await collection.updateOne({}, { $set: { before: null, createdAt: null, 'after.markedAt': null, 'after.markedBy': null } });
    entry = (await audit(l)).body.data.entries[0]; assert.equal(entry.createdAt, null); assert.equal(entry.after.markedAt, null);
    await collection.updateOne({}, { $set: { 'after.revision': -0.5 } });
    assert.equal((await audit(l)).body.data.entries[0].after.revision, -0.5);
  });

  test('body validation preserves strict fields, no coercion, trimmed UTF-16 bounds and raw padding', async () => {
    const l = await lecture();
    for (const body of [null, [], {}, input({ extra: true }), input({ status: 'excused' }), input({ reason: 3 }), input({ reason: '  a  ' }),
      input({ reason: 'x'.repeat(1001) }), input({ reason: '😀'.repeat(501) }), input({ expectedRevision: undefined }), input({ expectedRevision: '0' }),
      input({ expectedRevision: -1 }), input({ expectedRevision: 0.5 }), input({ expectedRevision: Number.MAX_SAFE_INTEGER + 1 })]) {
      assert.equal((await correct(l, body)).response.status, 400);
    }
    assert.equal((await correct(l, undefined, { raw: '{' })).response.status, 400);
    assert.equal((await correct(l, undefined, { raw: 'status=present&reason=valid&expectedRevision=0', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).response.status, 400);
    assert.equal(await Attendance.countDocuments(), 0); assert.equal(await mongoose.connection.collection('attendanceaudits').countDocuments(), 0);
    assert.equal((await correct(l, input({ reason: ' '.repeat(1001) + '😀x' + ' '.repeat(1001) }))).response.status, 200);
    assert.equal((await correct(l, input({ reason: '😀'.repeat(500), expectedRevision: 1 }))).response.status, 200);
    assert.equal((await correct(l, undefined, { raw: JSON.stringify(input({ reason: 'x'.repeat(65536) })) })).response.status, 413);
  });

  test('authentication, role, ownership, IDs, eligibility and stale reviews retain actual errors', async () => {
    const l = await lecture();
    assert.equal((await audit(l, '', { user: null })).response.status, 401);
    assert.equal((await correct(l, input(), { headers: { Cookie: '' } })).response.status, 403);
    for (const user of [f.student, f.otherTeacher]) {
      assert.equal((await correct(l, input(), { user })).response.status, 403);
      assert.equal((await audit(l, '', { user })).response.status, 403);
    }
    assert.equal((await request('correctAttendance', path(l, 'override', f.foreignStudent.id), { body: input() })).response.status, 403);
    for (const operation of ['override','audit']) {
      const id = operation === 'override' ? 'correctAttendance' : 'getAttendanceAudit';
      assert.equal((await request(id, path({ id: 'invalid' }, operation), { ...(operation === 'override' ? { body: input() } : {}) })).response.status, 400);
      assert.equal((await request(id, path({ id: new mongoose.Types.ObjectId().toString() }, operation), { ...(operation === 'override' ? { body: input() } : {}) })).response.status, 404);
    }
    assert.equal((await correct(l, input({ expectedRevision: 0 }))).response.status, 409);
    await correct(l); assert.equal((await correct(l)).response.status, 409);
    assert.equal((await correct(l, input({ expectedRevision: 0 }))).response.status, 409);
    for (const changes of [{ rosterFrozenAt: undefined, roster: undefined }, { status: 'scheduled' }, { status: 'cancelled' }, { deletedAt: new Date() }]) {
      assert.equal((await correct(await lecture(changes))).response.status, 409);
    }
  });

  test('feature hiding precedes controller checks while owner audit remains available after deletion', async () => {
    const l = await lecture(); await correct(l); await l.updateOne({ deletedAt: new Date() });
    f.app.locals.features.attendanceOverrides = false;
    try {
      assert.equal((await correct(l, {})).response.status, 404);
      assert.equal((await correct(l, {}, { user: f.otherTeacher })).response.status, 404);
      assert.equal((await correct(l, {}, { user: f.student })).response.status, 403);
      assert.equal((await audit(l)).body.data.pagination.total, 1);
      const upper = await request('getAttendanceAudit', path({ id: l.id.toUpperCase() }, 'audit', f.student.id.toUpperCase()));
      assert.equal(upper.body.data.pagination.total, 1);
      for (const target of [f.foreignStudent.id, f.otherTeacher.id, new mongoose.Types.ObjectId().toString()]) {
        assert.equal((await request('getAttendanceAudit', path(l, 'audit', target))).body.data.pagination.total, 0);
      }
    } finally { f.app.locals.features.attendanceOverrides = true; }
  });

  test('unsafe checks precede parsing and early CORS omits privacy headers', async () => {
    const l = await lecture();
    const forbidden = await correct(l, undefined, { raw: '{', headers: { 'X-CSRF-Token': '' } }); assert.equal(forbidden.response.status, 403); assert.equal(forbidden.body.code, 'CSRF_INVALID');
    assert.equal((await correct(l, input(), { headers: { 'Sec-Fetch-Site': 'cross-site' } })).response.status, 403);
    const cors = await correct(l, input(), { headers: { Origin: 'https://disallowed.example' }, privacy: false });
    assert.equal(cors.response.status, 403); assert.equal(cors.response.headers.get('cache-control'), null); assert.equal(cors.response.headers.get('x-robots-tag'), null);
    assert.equal((await audit(l, '', { headers: { Origin: '', 'X-CSRF-Token': '' } })).response.status, 200);
  });

  test('shared read/write quota and draining responses preserve cookies and retry headers', async t => {
    const now = Date.now(); t.mock.method(Date, 'now', () => now); const l = await lecture(); await audit(l); await correct(l);
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 180 } });
    for (const result of [await audit(l), await correct(l)]) {
      assert.equal(result.response.status, 429); assert.match(result.response.headers.get('retry-after'), /^[1-9][0-9]*$/); assert.equal(result.response.headers.get('set-cookie'), null);
    }
    f.app.locals.draining = true;
    try { for (const result of [await audit(l), await correct(l)]) { assert.equal(result.response.status, 503); assert.equal(result.response.headers.get('retry-after'), '1'); } }
    finally { f.app.locals.draining = false; }
  });

  test('audit storage fallback and correction audit-insert failure retain error shapes and rollback', async t => {
    t.mock.method(console, 'error', () => {}); const l = await lecture(); const row = await scan(l);
    const admin = mongoose.connection.getClient().db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['aggregate'], errorCode: 2 } });
    try { const result = await audit(l); assert.equal(result.response.status, 500); assert.equal('requestId' in result.body, false); }
    finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
    await mongoose.connection.db.command({ collMod: 'attendanceaudits', validator: { reason: { $eq: 'impossible-synthetic' } }, validationLevel: 'strict' });
    try {
      const result = await correct(l, input({ expectedRevision: 0 })); assert.equal(result.response.status, 500); assert.equal('requestId' in result.body, false);
      assert.equal((await Attendance.findById(row._id)).revision, 0); assert.equal(await mongoose.connection.collection('attendanceaudits').countDocuments(), 0);
      assert.equal((await l.constructor.findById(l._id)).attendanceRevision, 0);
    } finally { await mongoose.connection.db.command({ collMod: 'attendanceaudits', validator: {} }); }
  });

  test('real correction transaction busy/uncertain outcomes use shared schemas with owned fault cleanup', async () => {
    const l = await lecture(); const control = new mongoose.mongo.MongoClient(f.replica.getUri()); await control.connect();
    const admin = control.db('admin'), client = mongoose.connection.getClient(); let transactionSession;
    const track = event => { if (event.commandName === 'commitTransaction') transactionSession = event.command.lsid; };
    client.on('commandStarted', track);
    try {
      for (const [code, data] of [['TRANSACTION_BUSY', { failCommands: ['update'], errorCode: 112, errorLabels: ['TransientTransactionError'] }],
        ['TRANSACTION_UNCERTAIN', { failCommands: ['commitTransaction'], errorCode: 91, errorLabels: ['UnknownTransactionCommitResult'] }]]) {
        await admin.command({ configureFailPoint: 'failCommand', mode: { times: 6 }, data });
        try { const result = await correct(l); assert.equal(result.response.status, 503); assert.equal(result.body.code, code); assert.equal(result.response.headers.get('retry-after'), null); }
        finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
      }
    } finally {
      client.off('commandStarted', track);
      try { if (transactionSession) await admin.command({ killSessions: [transactionSession] }); }
      finally {
        try { await control.close(); }
        finally {
          try { await mongoose.disconnect(); }
          finally { await connectDB(f.replica.getUri() + '&monitorCommands=true'); }
        }
      }
    }
  });

});
