#!/usr/bin/env bun
// Runs after `trunk build --release`: see bin/wasm-size.ts for why.

import {Glob} from 'bun'
import {join} from 'node:path'
import {withWasmSize} from './wasm-size'

const dist = join(import.meta.dir, '..', 'dist')
const [wasmFile] = [...new Glob('*.wasm').scanSync({cwd: dist})]
if (wasmFile === undefined) {
  throw new Error('dist/ has no wasm module')
}
const indexPath = join(dist, 'index.html')
const html = await Bun.file(indexPath).text()
const size = Bun.file(join(dist, wasmFile)).size
await Bun.write(indexPath, withWasmSize({html, wasmPath: `/${wasmFile}`, size}))
