import {execValidator} from '@tanstack/react-start'
import {expect, test} from 'vitest'

import {subscribeToNewsletterInputSchema} from './newsletter-input'

const LONGEST_EMAIL = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`

test.each([
  ['monica@example.com', 'monica@example.com'],
  ['  monica@example.com\n', 'monica@example.com'],
  ["o'brien+news@example.co.uk", "o'brien+news@example.co.uk"],
  [LONGEST_EMAIL, LONGEST_EMAIL],
])('accepts %j as %j', async (email, expected) => {
  await expect(execValidator(subscribeToNewsletterInputSchema, {email})).resolves.toEqual({
    email: expected,
  })
})

test.each([
  ['an empty address', {email: ''}, 'invalid_format'],
  ['only spaces', {email: '   '}, 'invalid_format'],
  ['no @', {email: 'monica'}, 'invalid_format'],
  ['no domain', {email: 'monica@'}, 'invalid_format'],
  ['no local part', {email: '@example.com'}, 'invalid_format'],
  ['a space inside', {email: 'monica smith@example.com'}, 'invalid_format'],
  ['an address over 254 characters', {email: `a${LONGEST_EMAIL}`}, 'too_big'],
  ['a number', {email: 1}, 'invalid_type'],
  ['an object in place of the address', {email: {address: 'monica@example.com'}}, 'invalid_type'],
  ['no email field', {}, 'invalid_type'],
])('refuses %s', async (_name, input, code) => {
  await expect(execValidator(subscribeToNewsletterInputSchema, input)).rejects.toThrow(
    `"code": "${code}"`,
  )
})
