// trunk 0.22.2 writes the wasm size into index.html before wasm-opt shrinks
// the file, so the loading bar in loader.js would stop at about half.

export interface WithWasmSizeParams {
  readonly html: string
  readonly wasmPath: string
  readonly size: number
}

// Returns the page with the real size in trunk's initializer call. Throws if
// the call is not there, so a trunk upgrade that changes it fails the build.
export function withWasmSize({html, wasmPath, size}: WithWasmSizeParams): string {
  const call = `__trunkInitializer(init, '${wasmPath}', `
  const start = html.indexOf(call)
  if (start === -1) {
    throw new Error(`index.html has no trunk initializer call for ${wasmPath}`)
  }
  const sizeStart = start + call.length
  const sizeEnd = html.indexOf(',', sizeStart)
  return `${html.slice(0, sizeStart)}${size}${html.slice(sizeEnd)}`
}
