import {expect, test} from 'bun:test'
import {cacheControl, isGameFile} from './game-files'

test('the wasm module and the assets/ tree go to R2', () => {
  expect(isGameFile('battleground-486b1d2079642af9_bg.wasm')).toBe(true)
  expect(isGameFile('assets/sprites/player.png')).toBe(true)
})

test('the page and its scripts stay static assets', () => {
  expect(isGameFile('index.html')).toBe(false)
  expect(isGameFile('battleground-929200f780fa63eb.js')).toBe(false)
  expect(isGameFile('loader-1a2b3c4d5e6f7a8b.js')).toBe(false)
})

test('a hashed wasm file is cached for a year', () => {
  expect(cacheControl('battleground-486b1d2079642af9_bg.wasm')).toBe(
    'public, max-age=31536000, immutable',
  )
})

test('an asset without a hash is cached for five minutes', () => {
  expect(cacheControl('assets/sprites/player.png')).toBe('public, max-age=300')
  expect(cacheControl('battleground_bg.wasm')).toBe('public, max-age=300')
})
