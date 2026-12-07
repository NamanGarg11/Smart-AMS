import { mkdir, mkdtemp, rm, statfs, lstat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, Lecture, Attendance } from '../../src/models/index.js';
import { lectureIdentityDay } from '../../src/utils/lectureIdentity.js';
import { migrateIndexes } from '../migrate-indexes.js';
import { runRoot, fixtureClientLimits } from './config.js';
import { baselineVolume, volumeRecipe, boundedBatches, fixtureId, assertBaselineSpace } from './volume.js';
import { performance } from 'node:perf_hooks';
import { fixtureMetadata } from './report.js';

const ownership = new WeakSet(), recoveryOwnership = new WeakSet();
export const assertOwned = owned => { if (!ownership.has(owned)) throw new Error('Only this harness may own fixture databases'); };
export const assertRecoveryOwned = owned => { assertOwned(owned); if (!recoveryOwnership.has(owned)) throw new Error('Recovery requires TTL-disabled owned database'); return owned.db; };

export async function createOwnedDatabase({ volume, recovery = false } = {}) {
  // mongodb-memory-server resolves MONGOMS_* before explicit options. Ignore all
  // inherited overrides so systemBinary/ports/paths cannot redirect this run.
  for (const key of Object.keys(process.env)) if (key.startsWith('MONGOMS_')) delete process.env[key];
  // Supported by installed resolveConfig.js: fail closed without the cached binary,
  // avoiding download progress on the machine-readable report stream.
  process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';
  const { MongoMemoryReplSet } = await import('mongodb-memory-server-core');
  await mkdir(runRoot, { recursive: true, mode: 0o700 });
  const rootInfo = await lstat(runRoot);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || rootInfo.mode & 0o077 ||
      process.getuid && rootInfo.uid !== process.getuid()) throw new Error('Harness requires private owned run root');
  const filesystem = await statfs(runRoot);
  if (filesystem.type === 0x01021994) throw new Error('Harness requires disk-backed storage');
  const freeDiskBytesBeforeSeed = volume === 'baseline' ? assertBaselineSpace(filesystem) : filesystem.bavail * filesystem.bsize;
  const directory = await mkdtemp(runRoot + '/sih-perf-run-');
  const databaseName = 'sih_perf_' + randomBytes(12).toString('hex');
  let replica, client;
  const close = async () => {
    try { if (client) await client.close(); }
    finally { try { if (replica) await replica.stop(); } finally { await rm(directory, { recursive: true, force: true }); } }
  };
  try {
    const dbPath = directory + '/mongo';
    await mkdir(dbPath);
    replica = new MongoMemoryReplSet({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      instanceOpts: [{ dbPath, args: ['--wiredTigerCacheSizeGB', '0.25', ...(recovery ? ['--setParameter', 'ttlMonitorEnabled=false'] : [])] }],
      replSet: { count: 1, storageEngine: 'wiredTiger', dbName: databaseName },
    });
    await replica.start();
    const uri = replica.getUri(databaseName);
    client = new mongoose.mongo.MongoClient(uri, fixtureClientLimits({ recovery, volume }));
    await client.connect();
    const db = client.db(databaseName);
    const migration = await migrateIndexes(db, { apply: true });
    if (!migration.applied) throw new Error('Owned empty database migration blocked');
    const owned = { db, uri, directory, close, freeDiskBytesBeforeSeed, indexes: {},
      mongoPid: replica.servers[0]?.instanceInfo?.instance?.mongodProcess?.pid };
    ownership.add(owned);
    if (recovery) {
      if ((await db.admin().command({ getParameter: 1, ttlMonitorEnabled: 1 })).ttlMonitorEnabled !== false) throw new Error('TTL monitor is enabled');
      recoveryOwnership.add(owned);
    }
    for (const name of ['users', 'lectures', 'attendances', 'qrsessions', 'authsessions', 'requestcounters']) {
      owned.indexes[name] = (await db.collection(name).indexes()).map(i => ({ name: i.name, unique: Boolean(i.unique) }));
    }
    return Object.freeze(owned);
  } catch (error) { await close(); throw error; }
}

export async function seedFixtures(owned, { classes, students, volume, signal, onProgress, onMetadata }) {
  const started = performance.now();
  const checkAbort = () => { if (signal?.aborted) throw Object.assign(new Error('Seed cancelled'), { code: 'SEED_CANCELLED' }); };
  checkAbort();
  assertOwned(owned);
  if (!Number.isInteger(classes) || classes < 1 || classes > 20 || !Number.isInteger(students) || students < 1 || students > 200 || classes * students > 1000) {
    throw new Error('Fixture bounds exceeded');
  }
  for (const name of ['users', 'lectures', 'attendances', 'qrsessions', 'authsessions']) {
    if (await owned.db.collection(name).countDocuments({}, { maxTimeMS: 120000 })) throw new Error('Seed requires empty owned database');
  }
  const password = randomBytes(24).toString('base64url'), hash = await bcrypt.hash(password, 12);
  const groups = [], now = new Date(), histories = [], historicalAttendance = [];
  const insert = async (model, docs) => {
    for (let offset = 0; offset < docs.length; offset += 200) {
      checkAbort();
      await owned.db.collection(model.collection.name).insertMany(docs.slice(offset, offset + 200));
    }
  };
  const document = (model, fields) => new model({ ...fields, createdAt: now, updatedAt: now }).toObject();
  for (let c = 0; c < classes; c++) {
    checkAbort();
    const cohort = { department: 'Synthetic', class: 'PERF' + c, section: 'A' };
    const makeUser = (role, n) => document(User, { ...cohort, role, password: hash, name: `Synthetic ${role} ${c} ${n}`,
      email: `${role}${c}n${n}@example.com`, employeeId: `${role}${c}n${n}` });
    const teacher = makeUser('teacher', 0), members = Array.from({ length: students }, (_, n) => makeUser('student', n));
    await insert(User, [teacher, ...members]);
    const lectureFields = { ...cohort, teacherId: teacher._id, teacherName: teacher.name,
      lectureNumber: '1', lectureName: 'Synthetic lesson', subject: 'Synthetic', date: now, startTime: '09:00', endTime: '10:00' };
    const lecture = document(Lecture, lectureFields);
    const roster = members.map(s => ({ studentId: s._id, name: s.name, employeeId: s.employeeId, email: s.email }));
    for (let day = 1; day <= 2; day++) {
      const historical = document(Lecture, { ...lectureFields, date: new Date(now - day * 86400000),
        status: 'completed', roster, rosterFrozenAt: new Date(now - day * 86400000), totalStudents: students });
      histories.push(historical);
      for (const [n, student] of members.entries()) if ((n + day + 1) % 4 !== 0) historicalAttendance.push(document(Attendance, {
        studentId: student._id, studentName: student.name, studentEmployeeId: student.employeeId,
        lectureId: historical._id, lectureName: historical.lectureName, ...cohort,
        teacherId: teacher._id, teacherName: teacher.name, status: 'present', markedAt: historical.date,
        source: 'TEACHER_OVERRIDE', markedBy: 'SYNTHETIC_HISTORY' }));
    }
    await insert(Lecture, [lecture]);
    groups.push({ teacher, students: members, lecture });
  }
  await insert(Lecture, histories);
  await insert(Attendance, historicalAttendance);
  const counts = {};
  for (const name of ['users', 'lectures', 'attendances']) counts[name] = await owned.db.collection(name).countDocuments({}, { maxTimeMS: 120000 });
  // Verify references independently in Mongo before creating sessions/timed load.
  const orphans = await owned.db.collection('attendances').aggregate([
    { $lookup: { from: 'users', localField: 'studentId', foreignField: '_id', as: 'student' } },
    { $lookup: { from: 'lectures', localField: 'lectureId', foreignField: '_id', as: 'lecture' } },
    { $lookup: { from: 'users', localField: 'teacherId', foreignField: '_id', as: 'teacher' } },
    { $match: { $or: [{ student: { $size: 0 } }, { lecture: { $size: 0 } }, { teacher: { $size: 0 } }] } }, { $count: 'count' },
  ], { maxTimeMS: 120000 }).toArray();
  if (orphans.length || counts.users !== classes * (students + 1) || counts.lectures !== classes * 3 ||
      counts.attendances !== historicalAttendance.length) throw new Error('Fixture count/reference verification failed');
  const fixture = { groups, password, counts, historyDays: 2 };
  onProgress?.({ ...counts, elapsedMs: performance.now() - started });
  onMetadata?.(fixtureMetadata(fixture));
  if (volume === 'baseline') await seedVolumeFixtures(owned, fixture, baselineVolume, { signal, onProgress, onMetadata });
  fixture.seedElapsedMs = performance.now() - started;
  onMetadata?.(fixtureMetadata(fixture));
  return fixture;
}

export async function reconcile(owned, attempts) {
  assertOwned(owned);
  const lectureIds = [...new Map(attempts.map(a => [a.lecture._id.toString(), a.lecture._id])).values()];
  const rows = await owned.db.collection('attendances').find({ lectureId: { $in: lectureIds } },
    { projection: { _id: 1, studentId: 1, lectureId: 1 }, maxTimeMS: 120000 }).toArray();
  const key = (student, lecture) => student.toString() + '/' + lecture.toString();
  const byKey = new Map(), attempted = new Map();
  for (const row of rows) { const k = key(row.studentId, row.lectureId); byKey.set(k, [...(byKey.get(k) || []), row]); }
  let acceptedMissing = 0, responseIdentityMismatches = 0, acceptedResponses = 0, failedOrUncertainCommitted = 0;
  for (const attempt of attempts) {
    const k = key(attempt.student._id, attempt.lecture._id), records = byKey.get(k) || [];
    if (attempt.dispatched || attempt.status !== undefined || attempt.timeout) attempted.set(k, attempt);
    if (attempt.status === 200) {
      acceptedResponses++;
      if (!records.length) acceptedMissing++;
      if (records.length !== 1 || records[0]._id.toString() !== attempt.responseId) responseIdentityMismatches++;
    } else if (records.length && attempted.has(k)) failedOrUncertainCommitted++;
  }
  return { expectedDistinct: new Set(attempts.map(a => key(a.student._id, a.lecture._id))).size, durableRows: rows.length, acceptedResponses, acceptedMissing,
    responseIdentityMismatches, duplicateGroups: [...byKey.values()].filter(r => r.length > 1).length,
    failedOrUncertainCommitted, unattemptedCommitted: [...byKey.keys()].filter(k => !attempted.has(k)).length };
}

export async function seedVolumeFixtures(owned, fixture, profile, { signal, onProgress, onMetadata } = {}) {
  assertOwned(owned);
  const classes = fixture.groups.length, students = fixture.groups[0].students.length;
  // Validate arithmetic before any mutation, including the internal miniature recipe.
  volumeRecipe(profile, fixture.counts, classes, students).next();
  for (const name of ['users', 'lectures', 'attendances']) {
    if (await owned.db.collection(name).countDocuments({}, { maxTimeMS: 120000 }) !== fixture.counts[name]) throw new Error('Volume base count mismatch');
  }
  const started = performance.now(), now = new Date(), cohorts = [...fixture.groups];
  const progress = { users: fixture.counts.users, lectures: fixture.counts.lectures, attendances: fixture.counts.attendances };
  const announce = () => {
    const snapshot = { ...progress, elapsedMs: Math.round(performance.now() - started) };
    onProgress?.(snapshot);
    process.stderr.write(JSON.stringify({ stage: 'volume_seed', ...snapshot }) + '\n');
  };
  const checkAbort = () => { if (signal?.aborted) throw Object.assign(new Error('Seed cancelled'), { code: 'SEED_CANCELLED' }); };
  const timer = setInterval(announce, 30000);
  let knownZero = 0, liveHistory = 0, archiveHistory = 0;
  const defaults = Model => { const row = new Model().toObject(); delete row._id; return row; };
  const userDefaults = defaults(User), lectureDefaults = defaults(Lecture), attendanceDefaults = defaults(Attendance);
  const insert = async (name, rows) => { checkAbort(); if (rows.length) { await owned.db.collection(name).insertMany(rows); progress[name] += rows.length; onProgress?.({ ...progress, elapsedMs: performance.now() - started }); } };
  try {
    for (let c = 0; c < profile.archiveCohorts; c++) {
      const teacher = fixture.groups[c % classes].teacher;
      const members = Array.from({ length: profile.archiveStudents }, (_, n) => ({ ...userDefaults,
        _id: new mongoose.Types.ObjectId(fixtureId('user', c * profile.archiveStudents + n)),
        department: 'Synthetic', class: 'ARCHIVE' + c, section: 'A', role: 'student',
        name: `Synthetic archive ${c} ${n}`, email: `archive${c}n${n}@example.com`, employeeId: `archive${c}n${n}`,
        password: teacher.password, createdAt: now, updatedAt: now }));
      if (c === 0) await User.hydrate(members[0]).validate();
      await insert('users', members);
      cohorts.push({ teacher, students: members });
    }
    for (const cohort of cohorts) cohort.roster = cohort.students.map(s => ({ studentId: s._id, name: s.name, employeeId: s.employeeId, email: s.email }));
    let attendanceBatch = [], validated = false;
    for (const batch of boundedBatches(volumeRecipe(profile, fixture.counts, classes, students), 100)) {
      checkAbort();
      const lectures = [];
      for (const row of batch) {
        const cohort = cohorts[row.cohort], member = cohort.students[0], teacher = cohort.teacher;
        const date = new Date(now - (1 + Math.floor(row.index / 140)) * 86400000);
        const lecture = { ...lectureDefaults, _id: new mongoose.Types.ObjectId(fixtureId('lecture', row.index)),
          department: member.department, class: member.class, section: member.section, teacherId: teacher._id, teacherName: teacher.name,
          lectureNumber: String(row.index + 3), lectureName: 'Synthetic historical lesson', subject: 'Synthetic',
          date, identityDay: lectureIdentityDay(date), startTime: `${String(8 + row.index % 10).padStart(2, '0')}:00`, endTime: `${String(9 + row.index % 10).padStart(2, '0')}:00`,
          status: 'completed', roster: cohort.roster, rosterFrozenAt: date, totalStudents: cohort.students.length,
          presentStudents: row.attendees, absentStudents: cohort.students.length - row.attendees,
          createdAt: date, updatedAt: date };
        if (!validated) await Lecture.hydrate(lecture).validate();
        lectures.push(lecture);
        if (!row.attendees) knownZero++;
        if (row.live) liveHistory++; else archiveHistory++;
        for (let n = 0; n < row.attendees; n++) {
          const student = cohort.students[(row.offset + n) % cohort.students.length];
          const attendance = { ...attendanceDefaults, studentId: student._id, studentName: student.name,
            studentEmployeeId: student.employeeId, lectureId: lecture._id, lectureName: lecture.lectureName,
            class: lecture.class, section: lecture.section, teacherId: teacher._id, teacherName: teacher.name,
            status: n % 11 === 0 ? 'late' : 'present', markedAt: date, source: 'TEACHER_OVERRIDE', markedBy: 'SYNTHETIC_HISTORY',
            createdAt: date, updatedAt: date };
          if (!validated) { await Attendance.hydrate(attendance).validate(); validated = true; }
          attendanceBatch.push(attendance);
          if (attendanceBatch.length === 1000) { await insert('attendances', attendanceBatch); attendanceBatch = []; }
        }
      }
      await insert('lectures', lectures);
      if ((progress.lectures - fixture.counts.lectures) % 5000 === 0) announce();
    }
    await insert('attendances', attendanceBatch);
    const expected = { users: profile.users, lectures: profile.lectures, attendances: profile.attendances }, counts = {};
    for (const name of Object.keys(expected)) counts[name] = await owned.db.collection(name).countDocuments({}, { maxTimeMS: 120000 });
    if (Object.keys(expected).some(name => counts[name] !== expected[name])) throw new Error('Volume count verification failed');
    fixture.counts = counts;
    fixture.referenceAudit = await auditVolumeReferences(owned, { signal });
    onMetadata?.(fixtureMetadata(fixture));
    fixture.historyDays = Math.max(fixture.historyDays, 1 + Math.floor((profile.lectures - classes * 3 - 1) / 140));
    fixture.definition = { profile: profile === baselineVolume ? 'baseline' : 'internal-miniature',
      teachers: classes, liveStudents: classes * students, archiveStudents: profile.archiveCohorts * profile.archiveStudents,
      liveCohorts: classes, archiveCohorts: profile.archiveCohorts, archiveStudentsPerCohort: profile.archiveStudents,
      scheduledLectures: classes, originalHistoricalLectures: classes * 2, addedLiveHistoryLectures: liveHistory,
      addedArchiveHistoryLectures: archiveHistory, addedKnownZeroCompletedLectures: knownZero,
      dateWindowDays: fixture.historyDays,
      rosterBatchLimit: 100, attendanceBatchLimit: 1000, legacyUnknownLectures: 0, cancelledLectures: 0 };
    onMetadata?.(fixtureMetadata(fixture));
    const summarizeCounts = rows => {
      const values = rows.sort((a, b) => a - b);
      return { samples: values.length, min: values[0], median: values[Math.floor(values.length / 2)], max: values.at(-1) };
    };
    const liveAttendance = [], liveLectures = [], teacherLectures = [];
    for (const group of fixture.groups) {
      checkAbort();
      liveAttendance.push(await owned.db.collection('attendances').countDocuments({ studentId: group.students[0]._id }, { maxTimeMS: 120000 }));
      liveLectures.push(await owned.db.collection('lectures').countDocuments({ 'roster.studentId': group.students[0]._id, status: 'completed' }, { maxTimeMS: 120000 }));
      teacherLectures.push(await owned.db.collection('lectures').countDocuments({ teacherId: group.teacher._id, status: 'completed' }, { maxTimeMS: 120000 }));
    }
    fixture.historyDistribution = { selection: 'first live student and owner in every live cohort; before load',
      liveStudentAttendance: summarizeCounts(liveAttendance), liveStudentCompletedRosterLectures: summarizeCounts(liveLectures),
      liveTeacherCompletedLectures: summarizeCounts(teacherLectures) };
    onMetadata?.(fixtureMetadata(fixture));
    const stats = await owned.db.command({ dbStats: 1, maxTimeMS: 120000 });
    fixture.storageBeforeLoad = { dataSizeBytes: stats.dataSize, storageSizeBytes: stats.storageSize,
      indexSizeBytes: stats.indexSize, totalSizeBytes: stats.totalSize };
    onMetadata?.(fixtureMetadata(fixture));
    fixture.seedVolumeElapsedMs = performance.now() - started;
    announce();
    return fixture;
  } finally { clearInterval(timer); }
}

async function auditVolumeReferences(owned, { signal }) {
  const started = performance.now();
  const audit = async (name, pipeline) => {
    if (signal?.aborted) throw Object.assign(new Error('Audit cancelled'), { code: 'SEED_CANCELLED' });
    const cursor = owned.db.collection(name).aggregate([...pipeline, { $count: 'count' }], { maxTimeMS: 120000, batchSize: 1 });
    try { return (await cursor.next())?.count || 0; } finally { await cursor.close(); }
  };
  // Equality lookups let Mongo use its native EQ_LOOKUP engine; foreign projection
  // pipelines force the classic engine and exceeded the unchanged 120s full-data bound.
  const lookup = (from, localField, as) => ({ $lookup: { from, localField, foreignField: '_id', as } });
  const invalidAttendance = await audit('attendances', [
    lookup('users', 'studentId', 'student'),
    lookup('users', 'teacherId', 'teacher'),
    lookup('lectures', 'lectureId', 'lecture'),
    { $set: { student: { $first: '$student' }, teacher: { $first: '$teacher' }, lecture: { $first: '$lecture' } } },
    { $match: { $expr: { $or: [
      { $ne: ['$student.role', 'student'] }, { $ne: ['$teacher.role', 'teacher'] },
      { $ne: ['$teacherId', '$lecture.teacherId'] }, { $ne: ['$class', '$lecture.class'] },
      { $ne: ['$section', '$lecture.section'] }, { $ne: ['$student.class', '$class'] },
      { $ne: ['$student.section', '$section'] },
      { $not: { $in: ['$studentId', { $ifNull: ['$lecture.roster.studentId', []] }] } },
    ] } } },
  ]);
  const invalidLectures = await audit('lectures', [
    lookup('users', 'teacherId', 'teacher'),
    lookup('users', 'roster.studentId', 'members'),
    { $match: { $expr: { $or: [
      { $ne: [{ $first: '$teacher.role' }, 'teacher'] },
      { $and: [{ $eq: ['$status', 'completed'] }, { $or: [
        { $ne: [{ $size: '$members' }, { $size: { $ifNull: ['$roster', []] } }] },
        { $ne: ['$totalStudents', { $size: '$members' }] },
        { $gt: [{ $size: { $filter: { input: '$members', as: 'm', cond: { $or: [
          { $ne: ['$$m.role', 'student'] }, { $ne: ['$$m.class', '$class'] },
          { $ne: ['$$m.section', '$section'] }, { $ne: ['$$m.department', '$department'] },
        ] } } } }, 0] },
      ] }] },
    ] } } },
  ]);
  if (invalidAttendance || invalidLectures) throw new Error('Volume reference verification failed');
  return { full: true, invalidAttendance, invalidLectures, maxTimeMSPerAggregation: 120000, elapsedMs: performance.now() - started };
}
