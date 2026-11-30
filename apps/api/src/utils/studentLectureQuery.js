import { reportOptions } from './reportQueries.js';

// Shared by the endpoint and owned-fixture diagnostics so probes cannot drift.
export function studentLectureQuery(user, query = {}) {
  if (Object.keys(query).some(key => !['page', 'limit', 'date'].includes(key))) {
    throw Object.assign(new Error('Invalid lecture filters'), { status: 400 });
  }
  const { page, limit, start, end } = reportOptions({ page: query.page, limit: query.limit,
    startDate: query.date, endDate: query.date });
  const filter = { deletedAt: null, $or: [
    { 'roster.studentId': user._id },
    ...(user.class && user.section ? [{ rosterFrozenAt: { $exists: false }, class: user.class, section: user.section }] : []),
  ] };
  if (start !== undefined) filter.date = { $gte: new Date(start), $lt: new Date(end) };
  return { filter, sort: { date: -1, startTime: -1, _id: -1 }, page, limit, skip: (page - 1) * limit };
}
