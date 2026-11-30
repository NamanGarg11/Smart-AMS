// Preserve the existing duplicate lookup's fixed India offset, including historical dates.
export const LECTURE_IDENTITY_INDEX = 'lecture_identity_unique';
export const LECTURE_IDENTITY_KEY = { teacherId: 1, lectureNumber: 1, class: 1, section: 1, identityDay: 1 };
export const INDIA_OFFSET_MS = 19800000;

export function lectureIdentityDay(date) {
  if (!(date instanceof Date) && typeof date !== 'string') return undefined;
  const shifted = new Date(new Date(date).getTime() + INDIA_OFFSET_MS);
  if (!Number.isFinite(shifted.getTime())) return undefined;
  const day = shifted.toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
}

export const sameIdentityKey = key => Boolean(key && Object.keys(key).length === 5 &&
  Object.entries(LECTURE_IDENTITY_KEY).every(([field, value]) => key[field] === value));
export const hasIdentityFields = key => Boolean(key && Object.keys(key).length === 5 &&
  Object.keys(LECTURE_IDENTITY_KEY).every(field => key[field] === 1 || key[field] === -1));
export const compatibleIdentityIndex = index => index.name === LECTURE_IDENTITY_INDEX &&
  JSON.stringify(Object.entries(index.key || {})) === JSON.stringify(Object.entries(LECTURE_IDENTITY_KEY)) &&
  index.unique === true && !index.sparse && !index.partialFilterExpression &&
  (!index.collation || index.collation.locale === 'simple');

export const isLectureIdentityDuplicate = error => error.code === 11000 && sameIdentityKey(error.keyPattern) &&
  typeof error.message === 'string' && error.message.includes(`index: ${LECTURE_IDENTITY_INDEX} dup key`);

// Invalid/missing BSON dates never reach $dateToString; years outside request-supported 0000..9999 are invalid.
export const identityDayExpression = { $cond: [{ $and: [
  { $eq: [{ $type: '$date' }, 'date'] },
  { $gte: ['$date', new Date(new Date('0000-01-01T00:00:00Z').getTime() - INDIA_OFFSET_MS)] },
  { $lt: ['$date', new Date(new Date('+010000-01-01T00:00:00Z').getTime() - INDIA_OFFSET_MS)] },
] }, { $dateToString: { date: '$date', format: '%Y-%m-%d', timezone: '+05:30' } }, null] };
