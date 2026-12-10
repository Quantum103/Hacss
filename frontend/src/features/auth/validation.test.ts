import { describe, expect, it } from 'vitest';
import {
  isValidEmail,
  toRegisterPayload,
  validateLogin,
  validateRegistration,
  type RegistrationValues,
} from '@/features/auth/validation';

const validRegistration: RegistrationValues = {
  fullName: 'Иван Иванов',
  group: 'ИС-21',
  email: 'student@example.edu',
  password: 'correct-horse-123',
  passwordConfirmation: 'correct-horse-123',
};

describe('registration validation', () => {
  it('accepts a valid registration', () => {
    expect(validateRegistration(validRegistration)).toEqual({});
  });

  it('requires full name, group, email and both password fields', () => {
    const errors = validateRegistration({
      fullName: ' ',
      group: '',
      email: 'not-an-email',
      password: '',
      passwordConfirmation: '',
    });
    expect(errors).toHaveProperty('fullName');
    expect(errors).toHaveProperty('group');
    expect(errors).toHaveProperty('email');
    expect(errors).toHaveProperty('password');
    expect(errors).toHaveProperty('passwordConfirmation');
  });

  it('enforces backend character limits for name, group and password', () => {
    expect(validateRegistration({
      ...validRegistration,
      fullName: 'Я'.repeat(121),
      group: 'А'.repeat(121),
      password: 'x'.repeat(11),
      passwordConfirmation: 'x'.repeat(11),
    })).toMatchObject({
      fullName: expect.any(String),
      group: expect.any(String),
      password: expect.any(String),
    });
    expect(validateRegistration({
      ...validRegistration,
      password: 'x'.repeat(129),
      passwordConfirmation: 'x'.repeat(129),
    })).toHaveProperty('password');
  });

  it('rejects mismatched confirmation', () => {
    expect(validateRegistration({
      ...validRegistration,
      passwordConfirmation: 'another-password',
    })).toHaveProperty('passwordConfirmation', 'Пароли не совпадают.');
  });

  it('never sends password confirmation to the backend', () => {
    const payload = toRegisterPayload({
      ...validRegistration,
      email: ' Student@Example.edu ',
      fullName: ' Иван Иванов ',
      group: ' ИС-21 ',
    });
    expect(payload).toEqual({
      fullName: 'Иван Иванов',
      group: 'ИС-21',
      email: 'student@example.edu',
      password: 'correct-horse-123',
    });
    expect(payload).not.toHaveProperty('passwordConfirmation');
  });
});

describe('login validation', () => {
  it('accepts an email or curator full name and validates the password length', () => {
    expect(validateLogin({ email: 'student@example.edu', password: 'pass' })).toEqual({});
    expect(validateLogin({ email: 'Иванов Иван Иванович', password: 'pass' })).toEqual({});
    expect(validateLogin({ email: '', password: '' })).toMatchObject({
      email: expect.any(String),
      password: expect.any(String),
    });
    expect(validateLogin({ email: 'И'.repeat(121), password: 'pass' })).toHaveProperty('email');
    expect(validateLogin({ email: 'student@example.edu', password: 'x'.repeat(129) })).toHaveProperty('password');
  });
});

describe('email validation', () => {
  it('accepts a conventional email and rejects malformed addresses', () => {
    expect(isValidEmail('student@example.edu')).toBe(true);
    expect(isValidEmail('student@localhost')).toBe(false);
    expect(isValidEmail('student example.edu')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });
});
