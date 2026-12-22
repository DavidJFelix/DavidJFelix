import {expect, test} from 'vitest'
import {NEXT_THEME_MODE, THEME_MODES, type ThemeMode, themeModeSchema} from './schema'

test('parses the three contract modes verbatim', () => {
  for (const mode of THEME_MODES) {
    expect(themeModeSchema.parse(mode)).toBe(mode)
  }
})

test.each([null, undefined, 'blue', '', 'Dark'])('%j is outside the contract', (value) => {
  expect(themeModeSchema.safeParse(value).success).toBe(false)
})

test('the cycle order visits every mode before repeating', () => {
  const visited = new Set<ThemeMode>()
  let mode: ThemeMode = 'system'
  for (let press = 0; press < THEME_MODES.length; press += 1) {
    mode = NEXT_THEME_MODE[mode]
    visited.add(mode)
  }
  expect(visited.size).toBe(THEME_MODES.length)
  expect(mode).toBe('system')
})
