import type { Actor, QueryInput, ResourceId, Features, NativeLectureAttendancePage, NativeStudentPage, NativeTeacherPage, AuditRecord, Pagination, Schema } from '../types/internal.ts';
import type { AttendancePlannerInput } from '../utils/attendancePlanner.ts';
import { errorDetails } from '../types/internal.ts';
import { attendanceOverridesEnabled } from '../config/features.js';
import { Attendance, Lecture, User } from '../models/index.js';
import SessionEvidence from '../models/SessionEvidence.js';
import AttendanceAudit from '../models/AttendanceAudit.js';
import { studentReport, teacherReport, boundaryReview, reportOptions } from '../utils/reportQueries.js';
import { planAttendance } from '../utils/attendancePlanner.ts';

const rejected = (status: number, message: string) => Object.assign(new Error(message), { code: 'REPORT_ACCESS_REJECTED', status });
// Only errors from input parsers are approved for the transport's validation response.
function queryOptions(query: QueryInput) {
  try { return reportOptions(query); }
  catch (error) {
    if (errorDetails(error).status === 400) errorDetails(error).code = 'REPORT_QUERY_REJECTED';
    throw error;
  }
}
function plannerForecast(input: AttendancePlannerInput) {
  try { return planAttendance(input); }
  catch (error) {
    if (errorDetails(error).status === 400) errorDetails(error).code = 'REPORT_QUERY_REJECTED';
    throw error;
  }
}

export async function studentAttendanceReport({ actor, studentId, query }: { actor: Actor; studentId?: ResourceId; query: QueryInput }): Promise<NativeStudentPage> {
  const target = studentId ? await User.findById(studentId).select('class section').lean() : actor;
  queryOptions(query);
  return studentReport(actor, target || { _id: studentId! }, query);
}

export async function teacherAttendanceReport({ actor, query }: { actor: Actor; query: QueryInput }): Promise<NativeTeacherPage> {
  queryOptions(query);
  return teacherReport(actor, query);
}

export async function lectureAttendanceReport({ actorId, lectureId, attendanceOverrides, features = { attendanceOverrides } }: { actorId: ResourceId; lectureId: ResourceId; attendanceOverrides?: boolean; features?: Features }): Promise<NativeLectureAttendancePage> {
  const lecture = await Lecture.findById(lectureId);
  if (!lecture) throw rejected(404, 'Lecture not found');
  if (!lecture.teacherId.equals(actorId)) throw rejected(403, 'Access denied');
  const records = await Attendance.find({ lectureId: lecture._id }).lean();
  const evidence = await SessionEvidence.find({ _id: { $in: records.map(row => row.qrSessionId) } }).lean();
  const bySession = new Map(evidence.map(row => [row._id, row]));
  const byStudent = new Map(records.map(row => [row.studentId.toString(), row]));
  const known = Boolean(lecture.rosterFrozenAt);
  const roster = known ? lecture.roster! : records.map(row => ({ studentId: row.studentId,
    name: row.studentName, employeeId: row.studentEmployeeId, email: null }));
  const attendance = roster.map(student => {
    const record = byStudent.get(student.studentId.toString());
    return { student: { id: student.studentId, name: student.name, employeeId: student.employeeId, email: student.email },
      status: record?.status || 'absent', markedAt: record?.markedAt || null, markedBy: record?.markedBy || null,
      revision: record ? record.revision || 0 : null,
      lastCorrectedAt: record?.lastCorrectedAt || null,
      boundaryReview: boundaryReview(record, bySession.get(record?.qrSessionId!)) };
  });
  const presentCount = attendance.filter(row => row.status === 'present').length;
  const lateCount = attendance.filter(row => row.status === 'late').length;
  const totalStudents = known ? roster.length : null;
  const statistics = { totalStudents, presentCount, lateCount, attendedCount: presentCount + lateCount,
    absentCount: known ? attendance.filter(row => row.status === 'absent').length : null,
    attendancePercentage: known ? roster.length ? Math.round((presentCount + lateCount) / roster.length * 100) : 0 : null };
  const eligible = new Set(roster.map(row => row.studentId.toString()));
  return {
    lecture: { id: lecture._id, lectureName: lecture.lectureName, subject: lecture.subject, class: lecture.class,
      section: lecture.section, date: lecture.date, startTime: lecture.startTime, endTime: lecture.endTime, deletedAt: lecture.deletedAt },
    attendance, statistics, features: { attendanceOverridesEnabled: attendanceOverridesEnabled(features, lecture) }, coverage: { roster: known ? 'frozen' : 'unknown',
      unexpectedAttendanceRows: records.filter(row => !eligible.has(row.studentId.toString())).length,
      boundaryReviewCount: attendance.filter(row => row.boundaryReview === 'needs_review').length },
  };
}

export async function attendancePlannerReport({ actor, query }: { actor: Actor; query: QueryInput }): Promise<{ forecast: Schema['AttendanceForecast']; coverage: Schema['AttendanceHistoryCoverage']; assumptions: string[] }> {
  queryOptions({ subject: query.subject, limit: '1' });
  // Client-supplied identities/counts never establish the historical input.
  const report = await studentReport(actor, actor, { subject: query.subject, limit: '1' });
  // A subject filter cannot classify orphaned or unknown historical enrollment.
  // Conservatively withhold advice if the student's unfiltered history has gaps.
  const baseline = query.subject ? await studentReport(actor, actor, { limit: '1' }) : report;
  const coverage = { ...report.coverage,
    hasUnknownHistory: report.coverage.hasUnknownHistory || baseline.coverage.hasUnknownHistory };
  const forecast = plannerForecast({ attended: report.statistics.attendedClasses,
    total: report.statistics.totalClasses, targetPercent: query.targetPercent,
    remainingClasses: query.remainingClasses, hasUnknownHistory: coverage.hasUnknownHistory });
  return { forecast, coverage,
    assumptions: ['Completed eligible lectures only', 'Present and late count as attended',
      'The remaining-class count is your hypothetical scenario, not a verified schedule',
      'Forecast only; follow your institution\'s attendance rules'] };
}

export async function attendanceAuditReport({ actorId, lectureId, studentId, query }: { actorId: ResourceId; lectureId: ResourceId; studentId: ResourceId; query: QueryInput }): Promise<{ entries: AuditRecord[]; pagination: Pagination }> {
  const lecture = await Lecture.findById(lectureId).select('teacherId');
  if (!lecture) throw rejected(404, 'Lecture not found');
  if (!lecture.teacherId.equals(actorId)) throw rejected(403, 'Access denied');
  const options = queryOptions(query);
  const filter = { lectureId: lecture._id, studentId };
  const [entries, total] = await Promise.all([
    AttendanceAudit.find(filter).sort({ createdAt: -1, _id: -1 }).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
    AttendanceAudit.countDocuments(filter),
  ]);
  return { entries,
    pagination: { current: options.page, pages: Math.ceil(total / options.limit), total } };
}
