import validator from 'validator';

// HTTP validation trims before this check; the model retains its existing
// trim/lowercase setters. Issuance checks the same trimmed value and bound.
export function isAccountEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && validator.isEmail(value);
}
