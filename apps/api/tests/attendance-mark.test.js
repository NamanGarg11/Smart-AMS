import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { serializeAttendanceMark } from '../src/utils/attendanceMark.ts';

test('native mark projection preserves Date JSON semantics without invoking document JSON', () => {
  const native = {
    _id: new mongoose.Types.ObjectId('1'.repeat(24)), studentId: new mongoose.Types.ObjectId('2'.repeat(24)),
    lectureId: new mongoose.Types.ObjectId('3'.repeat(24)), teacherId: new mongoose.Types.ObjectId('4'.repeat(24)),
    studentName: 'Synthetic student', studentEmployeeId: 'S001', lectureName: 'Physics', class: 'BSc', section: 'A', teacherName: 'Teacher',
    status: 'absent', source: 'QR_SCAN', revision: 2, markedBy: 'TEACHER_OVERRIDE',
    markedAt: new Date(NaN), acceptedAt: new Date('2026-12-01T00:00:00.123Z'), lastCorrectedAt: null,
    ipAddress: '192.0.2.1', syntheticUnexpected: 'private',
    toJSON() { throw new Error('Document JSON must never define public mark output'); },
  };
  assert.deepEqual(JSON.parse(JSON.stringify(serializeAttendanceMark(native))), {
    _id: '1'.repeat(24), studentId: '2'.repeat(24), lectureId: '3'.repeat(24), teacherId: '4'.repeat(24),
    studentName: 'Synthetic student', studentEmployeeId: 'S001', lectureName: 'Physics', class: 'BSc', section: 'A', teacherName: 'Teacher',
    status: 'absent', source: 'QR_SCAN', revision: 2, markedBy: 'TEACHER_OVERRIDE',
    markedAt: null, acceptedAt: '2026-12-01T00:00:00.123Z', lastCorrectedAt: null,
  });
});
