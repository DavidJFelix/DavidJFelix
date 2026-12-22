import {testRule} from '../test-rule.ts'
import {noExportsInTest} from './no-exports-in-test.ts'

testRule({
  name: 'no-exports-in-test',
  rule: noExportsInTest,
  filename: 'file.ts',
  valid: [
    "test('a', () => {})",
    'export const a = 1',
    "test('a', () => {}); a.b = 1; a.exports = 1; module.a = 1; module[exports] = 1",
    "/a/.test('a'); export const a = 1",
    "export const test = base.extend({}); test.use({}); test.skip(a, 'b')",
    "export function testAll() { test('a', () => {}) }",
    'a(); export const b = 1',
    {code: "test('a', () => {}); exports = 1", filename: 'file.cjs'},
  ],
  invalid: [
    "test('a', () => {}); export const a = 1",
    "it('a', function () {}); export const a = 1",
    "describe('a', () => {}); export const a = 1",
    "test.skip('a', () => {}); export const a = 1",
    "test.each([1])('a', () => {}); export const a = 1",
    "test.each`a`('a', () => {}); export const a = 1",
    "test('a', {timeout: 1}, async () => {}); export {a}",
    "test('a', () => {}); export default 1",
    "test('a', () => {}); export * from 'a'",
    "test('a', () => {}); export type A = 1",
    "test('a', () => {}); export = 1",
    {code: "test('a', () => {}); module.exports = 1", filename: 'file.cjs'},
    {code: "test('a', () => {}); module.exports.a = 1", filename: 'file.cjs'},
    {code: "test('a', () => {}); module['exports'] = 1", filename: 'file.cjs'},
    {code: "test('a', () => {}); exports.a = 1", filename: 'file.cjs'},
    {code: "test('a', () => {}); exports.a.b = 1", filename: 'file.cjs'},
  ],
})
