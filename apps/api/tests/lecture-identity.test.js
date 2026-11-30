import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { Lecture } from '../src/models/index.js';
import { lectureIdentityDay } from '../src/utils/lectureIdentity.js';
import { fixtures } from './helpers/fixture.js';

// Synchronize the real reads/writes, rather than relying on timing sleeps to race.
async function barrierMethod(method, count, run) {
  const original = Lecture[method];
  let arrived = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  Lecture[method] = async function(...args) {
    const row = await original.apply(this, args);
    if (++arrived === count) release();
    await gate;
    return row;
  };
  try { return await run(); } finally { Lecture[method] = original; }
}

const duplicate = { success: false, message: 'Lecture with this number already exists for this class and date' };
describe('atomic lecture identity', { concurrency: false, timeout: 30000 }, () => {
  const f = fixtures();
  const body = changes => ({ lectureNumber: 'RACE', lectureName: 'Physics', subject: 'Physics',
    class: 'BSc', section: 'A', date: '2026-11-29', startTime: '09:00', endTime: '10:00', ...changes });
  const create = (changes = {}, user = f.teacher) => f.request('/api/lectures', { method: 'POST', user, body: body(changes) });
  const update = (lecture, changes) => f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body: changes });

  test('unsupported dates cannot produce an invented or overflowing canonical day', () => {
    for (const value of [null, undefined, 0, {}, new Date(NaN), new Date(8640000000000000), new Date(-8640000000000000)]) {
      assert.equal(lectureIdentityDay(value), undefined);
    }
  });

  test('many simultaneous same-identity creates persist exactly one row with safe duplicate responses', async () => {
    const responses = await barrierMethod('findOne', 8, () => Promise.all(Array.from({ length: 8 }, () => create())));
    assert.equal(responses.filter(row => row.status === 201).length, 1);
    for (const row of responses.filter(row => row.status !== 201)) {
      assert.equal(row.status, 400);
      assert.deepEqual(row.body, duplicate);
    }
    assert.equal(await Lecture.countDocuments(), 1);
    const stored = await Lecture.findOne();
    assert.equal(stored.identityDay, '2026-11-29');
    assert.equal('identityDay' in responses.find(row => row.status === 201).body.data.lecture, false);
  });

  test('identity dimensions are case sensitive, trimmed and independent of non-key fields', async () => {
    assert.equal((await create()).status, 201);
    for (const changes of [{ lectureNumber: ' RACE ' }, { lectureName: 'Different', subject: 'Other', startTime: '11:00', endTime: '12:00' }]) {
      assert.equal((await create(changes)).status, 400);
    }
    for (const changes of [{ lectureNumber: 'race' }, { class: 'Other' }, { section: 'B' }, { date: '2026-11-30' }]) {
      assert.equal((await create(changes)).status, 201);
    }
    assert.equal((await create({}, f.otherTeacher)).status, 201);
  });

  test('parallel distinct identities and teachers are permitted', async () => {
    const responses = await barrierMethod('findOne', 4, () => Promise.all([
      create(), create({ lectureNumber: 'OTHER' }), create({ section: 'B' }), create({}, f.otherTeacher),
    ]));
    assert.ok(responses.every(row => row.status === 201));
    assert.equal(await Lecture.countDocuments(), 4);
  });

  test('legacy timestamps use India day and soft deleted rows reserve identity', async () => {
    for (const [lectureNumber, date, expected] of [
      ['before', '2026-11-28T18:29:59.999Z', 201], ['start', '2026-11-28T18:30:00.000Z', 400],
      ['middle', '2026-11-29T08:15:00.000Z', 400], ['end', '2026-11-29T18:30:00.000Z', 201],
    ]) {
      await f.lecture({ lectureNumber, date: new Date(date), deletedAt: new Date() });
      assert.equal((await create({ lectureNumber })).status, expected);
    }
  });

  test('historical dates retain fixed India offset semantics through year zero', async () => {
    for (const [lectureNumber, date, day] of [
      ['zero', '0000-01-01T00:00:00Z', '0000-01-01'],
      ['historical', '1900-01-01T18:35:00Z', '1900-01-02'],
      ['upper', '9999-12-31T00:00:00Z', '9999-12-31'],
    ]) {
      await f.lecture({ lectureNumber, date: new Date(date) });
      assert.equal((await create({ lectureNumber, date: day })).status, 400);
      assert.equal((await Lecture.findOne({ lectureNumber })).identityDay, day);
    }
  });

  test('identity-changing update collides safely and date-only updates synchronize the key', async () => {
    const first = await f.lecture({ lectureNumber: 'ONE' });
    const second = await f.lecture({ lectureNumber: 'TWO' });
    const response = await update(second, { lectureNumber: 'ONE' });
    assert.equal(response.status, 400);
    assert.deepEqual(response.body, duplicate);
    assert.equal((await Lecture.findById(second._id)).lectureNumber, 'TWO');
    assert.equal((await update(second, { date: '2026-11-29' })).status, 200);
    assert.equal((await Lecture.findById(second._id)).identityDay, '2026-11-29');
    assert.equal((await update(first, { identityDay: '2026-11-29' })).status, 400);
    assert.equal((await create({ identityDay: '2026-11-30' })).status, 400);
  });

  test('concurrent updates to a shared identity persist exactly one winner', async () => {
    const lectures = await Promise.all(['ONE', 'TWO'].map(lectureNumber => f.lecture({ lectureNumber })));
    const rows = await barrierMethod('findById', 2, () => Promise.all(lectures.map(row => update(row, { lectureNumber: 'TARGET' }))));
    assert.deepEqual(rows.map(row => row.status).sort(), [200, 400]);
    assert.equal(await Lecture.countDocuments({ lectureNumber: 'TARGET' }), 1);
    assert.ok((await Lecture.find()).every(row => row.identityDay === '2026-11-28'));
  });

  test('concurrent create and update to a shared identity persist one winner', async () => {
    const lecture = await f.lecture({ lectureNumber: 'OLD', date: new Date('2026-11-29') });
    const originalCreate = Lecture.create, originalUpdate = Lecture.findOneAndUpdate;
    let arrived = 0, release;
    const gate = new Promise(resolve => { release = resolve; });
    const wait = async () => { if (++arrived === 2) release(); await gate; };
    Lecture.create = async function(...args) { await wait(); return originalCreate.apply(this, args); };
    Lecture.findOneAndUpdate = async function(...args) { await wait(); return originalUpdate.apply(this, args); };
    try {
      const rows = await Promise.all([create(), update(lecture, { lectureNumber: 'RACE' })]);
      assert.equal(rows.filter(row => [200, 201].includes(row.status)).length, 1);
      assert.deepEqual(rows.find(row => row.status === 400)?.body, duplicate);
      assert.equal(await Lecture.countDocuments({ lectureNumber: 'RACE' }), 1);
    } finally { Lecture.create = originalCreate; Lecture.findOneAndUpdate = originalUpdate; }
  });

  test('concurrent edits of the same record cannot overwrite a freshly derived date key', async () => {
    const lecture = await f.lecture();
    const rows = await barrierMethod('findById', 2, () => Promise.all([
      update(lecture, { date: '2026-11-29' }), update(lecture, { class: 'Other' }),
    ]));
    assert.deepEqual(rows.map(row => row.status).sort(), [200, 409]);
    const stored = await Lecture.findById(lecture._id);
    assert.equal(stored.identityDay, stored.date.toISOString().slice(0, 10));
  });

  test('unrelated duplicate and storage errors keep safe server failure semantics', async () => {
    const original = Lecture.create;
    try {
      for (const error of [Object.assign(new Error('private storage detail'), { code: 11000, keyPattern: { unrelated: 1 } }),
        Object.assign(new Error('index: unrelated_index dup key private storage detail'), { code: 11000,
          keyPattern: { teacherId: 1, lectureNumber: 1, class: 1, section: 1, identityDay: 1 } }), new Error('private storage detail')]) {
        Lecture.create = async () => { throw error; };
        const response = await create();
        assert.equal(response.status, 500);
        assert.equal(response.body.success, false);
        assert.equal(response.body.message, 'Error creating lecture');
        assert.equal(JSON.stringify(response.body).includes('private storage detail'), false);
      }
    } finally { Lecture.create = original; }
  });
  test('a case insensitive collection still permits case-distinct identities and guards case-only concurrent edits', async () => {
    await Lecture.collection.drop();
    await mongoose.connection.db.createCollection('lectures', { collation: { locale: 'en', strength: 2 } });
    await Lecture.createIndexes();
    const original = Lecture.findOneAndUpdate;
    try {
      assert.equal((await create()).status, 201);
      assert.equal((await create({ lectureNumber: 'race' })).status, 201);
      const lecture = await f.lecture({ lectureNumber: 'CASE' });
      Lecture.findOneAndUpdate = async function(...args) {
        await Lecture.collection.updateOne({ _id: lecture._id }, { $set: { lectureNumber: 'case' } });
        return original.apply(this, args);
      };
      assert.equal((await update(lecture, { class: 'Other' })).status, 409);
      const stored = await Lecture.findById(lecture._id);
      assert.equal(stored.lectureNumber, 'case');
      assert.equal(stored.class, 'BSc');
    } finally {
      Lecture.findOneAndUpdate = original;
      await Lecture.collection.drop();
      await mongoose.connection.db.createCollection('lectures');
      await Lecture.createIndexes();
    }
  });

});
