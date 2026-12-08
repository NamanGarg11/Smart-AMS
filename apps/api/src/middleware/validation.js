import { body, validationResult } from 'express-validator';
import { isAccountEmail } from '../utils/accountIdentity.ts';

// Handle validation errors
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array().map(error => ({
        field: error.path,
        message: error.msg
      }))
    });
  }
  
  next();
};

// Reject body containers before express-validator can coerce their values into strings.
const objectBody = (req, res, next) => {
  if (!req.body || Object.getPrototypeOf(req.body) !== Object.prototype) {
    return res.status(400).json({ success: false, message: 'Request body must be an object' });
  }
  next();
};
const stringField = field => body(field).isString().withMessage('Must be a string').bail();

// User registration validation
export const validateUserRegistration = [
  objectBody,
  stringField('name')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Name must be between 2 and 50 characters')
    .matches(/^[a-zA-Z\s]+$/)
    .withMessage('Name can only contain letters and spaces'),
    
  stringField('email')
    .trim()
    .isLength({ max: 254 })
    .withMessage('Email must not exceed 254 characters')
    .custom(isAccountEmail)
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
    
  stringField('employeeId')
    .trim()
    .isLength({ min: 3, max: 20 })
    .withMessage('Employee ID must be between 3 and 20 characters')
    .matches(/^[a-zA-Z0-9]+$/)
    .withMessage('Employee ID can only contain letters and numbers'),
    
  stringField('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, and one number'),

  body('password').custom(value => typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= 72)
    .withMessage('Password must not exceed 72 UTF-8 bytes'),
    
  stringField('role')
    .isIn(['teacher', 'student'])
    .withMessage('Role must be either teacher or student'),
    
  stringField('department')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Department must be between 2 and 50 characters'),
    
  // Invitation tokens are checked generically in the auth policy/service; do
  // not echo malformed tokens in validation errors or change student validation.

  // Conditional validation for students
  body('class')
    .if((value, { req }) => req.body.role === 'student' || value !== undefined)
    .isString().withMessage('Class must be a string').bail()
    .trim()
    .notEmpty()
    .withMessage('Class is required for students')
    .isLength({ max: 100 }).withMessage('Class must not exceed 100 characters'),
    
  body('section')
    .if((value, { req }) => req.body.role === 'student' || value !== undefined)
    .isString().withMessage('Section must be a string').bail()
    .trim()
    .notEmpty()
    .withMessage('Section is required for students')
    .isLength({ max: 50 }).withMessage('Section must not exceed 50 characters'),
    
  handleValidationErrors
];

// User login validation
export const validateUserLogin = [
  objectBody,
  stringField('email')
    .trim()
    .isLength({ max: 254 })
    .withMessage('Email must not exceed 254 characters')
    .custom(isAccountEmail)
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
    
  stringField('password')
    .notEmpty()
    .withMessage('Password is required'),

  body('password').custom(value => typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= 72)
    .withMessage('Password must not exceed 72 UTF-8 bytes'),
    
  handleValidationErrors
];

const lectureTextBounds = { lectureNumber: [1, 50], lectureName: [3, 100], subject: [1, 100], class: [1, 100], section: [1, 50] };
const lectureFields = [...Object.keys(lectureTextBounds), 'date', 'startTime', 'endTime'];
const normalizedTime = /^([01]\d|2[0-3]):[0-5]\d$/;

// Legacy stored times can have a single-hour digit. New request values must be HH:MM.
export const validLectureTimeRange = (start, end) => {
  const minutes = value => {
    if (typeof value !== 'string' || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
    const [hour, minute] = value.split(':').map(Number);
    return hour * 60 + minute;
  };
  return minutes(end) > minutes(start);
};

export function lectureValidationErrors(input, partial = false) {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype || !Object.keys(input).length ||
      Object.keys(input).some(field => !lectureFields.includes(field))) {
    return [{ field: 'body', message: 'Provide an object containing only editable lecture fields' }];
  }
  const errors = [];
  for (const field of lectureFields) {
    if (partial && !Object.hasOwn(input, field)) continue;
    const value = input[field];
    if (typeof value !== 'string') {
      errors.push({ field, message: 'Must be a string' });
      continue;
    }
    if (lectureTextBounds[field]) {
      const [min, max] = lectureTextBounds[field];
      input[field] = value.trim();
      if (input[field].length < min || input[field].length > max) {
        errors.push({ field, message: `Must be between ${min} and ${max} characters` });
      }
    } else if (field === 'date') {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00:00Z') : new Date(NaN);
      if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value) {
        errors.push({ field, message: 'Date must be a valid YYYY-MM-DD calendar day' });
      }
    } else if (!normalizedTime.test(value)) {
      errors.push({ field, message: 'Time must be in HH:MM format' });
    }
  }
  if (!partial && !errors.length && !validLectureTimeRange(input.startTime, input.endTime)) {
    errors.push({ field: 'endTime', message: 'End time must be later than start time' });
  }
  return errors;
}

export const validateLectureCreation = (req, res, next) => {
  const errors = lectureValidationErrors(req.body);
  if (errors.length) return res.status(400).json({ success: false, message: 'Validation failed', errors });
  next();
};
