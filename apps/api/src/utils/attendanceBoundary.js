// Evidence for review, never a status change or proof of cross-replica commit ordering.
export function boundaryReview(record, evidence) {
  if (!record || record.source === 'TEACHER_OVERRIDE') return 'not_applicable';
  const prepared = record.writePreparedAt || record.createdAt;
  if (!(record.acceptedAt instanceof Date) || !(prepared instanceof Date) || !evidence) return 'unavailable';
  const accepted = record.acceptedAt.getTime();
  if (prepared.getTime() < accepted || prepared.getTime() - accepted > 2000 ||
      (record.createdAt instanceof Date && record.createdAt.getTime() - accepted > 2000) ||
      (evidence.endedAt && accepted >= evidence.endedAt.getTime() - 1000)) return 'needs_review';
  return 'clear';
}
