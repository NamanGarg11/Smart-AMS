// Rollout controls never replace authentication, authorization, CSRF or QR policy.
function allowlist(env, name, validate, canonical = value => value) {
  if (env[name] === undefined) return null;
  let values;
  try { values = JSON.parse(env[name]); } catch { /* rejected below */ }
  if (!Array.isArray(values) || values.length > 1000 || !values.every(validate)) {
    throw new Error(`${name} must be a JSON array of at most 1000 valid entries`);
  }
  values = values.map(canonical);
  if (new Set(values.map(value => JSON.stringify(value))).size !== values.length) {
    throw new Error(`${name} must not contain duplicate entries`);
  }
  return values;
}
const exactText = value => typeof value === 'string' && value.length > 0 && value.length <= 100 && value.trim() === value;

export function configureFeatures(env = process.env) {
  return {
    attendanceOverrides: env.ATTENDANCE_OVERRIDES_ENABLED === 'true',
    teacherInvites: env.TEACHER_INVITES_ENABLED === 'true',
    attendanceOverrideCohorts: allowlist(env, 'ATTENDANCE_OVERRIDES_COHORTS', value =>
      value !== null && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).length === 2 && exactText(value.class) && exactText(value.section),
    value => ({ class: value.class, section: value.section })),
    attendanceOverrideLectureIds: allowlist(env, 'ATTENDANCE_OVERRIDES_LECTURE_IDS', value =>
      typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value), value => value.toLowerCase()),
  };
}

export function attendanceOverridesEnabled(features, lecture) {
  if (!features?.attendanceOverrides || !lecture?.rosterFrozenAt || lecture.deletedAt ||
      !['active', 'completed'].includes(lecture.status)) return false;
  const cohorts = features.attendanceOverrideCohorts;
  const ids = features.attendanceOverrideLectureIds;
  return (cohorts == null || cohorts.some(value => value.class === lecture.class && value.section === lecture.section)) &&
    (ids == null || ids.includes(String(lecture._id).toLowerCase()));
}
