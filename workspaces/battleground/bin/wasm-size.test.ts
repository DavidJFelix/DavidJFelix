import {expect, test} from 'bun:test'
import {withWasmSize} from './wasm-size'

const wasmPath = '/battleground-486b1d2079642af9_bg.wasm'
const html = `<script type="module">
const wasm = await __trunkInitializer(init, '${wasmPath}', 40719379, initializer(), true);
</script>`

test('replaces the size in the initializer call', () => {
  expect(withWasmSize({html, wasmPath, size: 19517799})).toBe(html.replace('40719379', '19517799'))
})

test('throws when the page has no initializer call for the wasm file', () => {
  expect(() => withWasmSize({html, wasmPath: '/other_bg.wasm', size: 1})).toThrow(
    'no trunk initializer call',
  )
})
