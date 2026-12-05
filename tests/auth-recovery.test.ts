import test from 'node:test';
import assert from 'node:assert/strict';
import { safeAuthNext, passwordValidation } from '../lib/auth-redirect';

test('auth destinations reject external and backslash redirects', () => {
  for (const input of ['https://evil.invalid', '//evil.invalid', '/\\evil.invalid', '/\n/evil.invalid', '', null]) assert.equal(safeAuthNext(input), '/dashboard');
  assert.equal(safeAuthNext('/update-password'), '/update-password');
  assert.equal(safeAuthNext('/copilot?template=custom'), '/copilot?template=custom');
  assert.equal(safeAuthNext('/dashboard?_rsc=internal'), '/dashboard');
  assert.equal(safeAuthNext('/copilot?template=custom&_rsc=internal'), '/copilot?template=custom');
  assert.equal(safeAuthNext(null, '/onboarding'), '/onboarding');
});
test('password validation requires length and confirmation', () => {
  assert.ok(passwordValidation('short', 'short'));
  assert.ok(passwordValidation('Fictional-test-password', 'different'));
  assert.equal(passwordValidation('Fictional-test-password', 'Fictional-test-password'), null);
});
