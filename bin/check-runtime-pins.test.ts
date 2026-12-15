import {expect, test} from 'bun:test'
import {
  COMPATIBILITY_DATE,
  checkDate,
  checkEngines,
  datePattern,
  expectedDate,
  MIRRORS,
  writeDate,
} from './check-runtime-pins'

function patternOf(file: string): RegExp {
  const pattern = datePattern(file)
  if (pattern === undefined) {
    throw new Error(`no date pattern for ${file}`)
  }
  return pattern
}

const TOML =
  'name = "app"\n# compatibility_date = "2020-01-01"\ncompatibility_date = "2026-04-29"\n'
const JSONC = '{\n  // a comment\n  "name": "app",\n  "compatibility_date": "2026-06-01",\n}\n'
const CLOUDFLARE_CONFIG = [
  "import {defineConfig} from 'cf/config'",
  '',
  'const shared = {',
  "  // compatibilityDate: '2020-01-01',",
  "  compatibilityDate: '2026-04-29',",
  "  compatibilityFlags: ['nodejs_compat'],",
  '}',
  '',
].join('\n')

test('a cloudflare.config.ts at the repo date produces no findings', () => {
  const text = `const worker = {\n  compatibilityDate: '${COMPATIBILITY_DATE}',\n}\n`
  const file = 'apps/a/cloudflare.config.ts'
  expect(checkDate({file, text, pattern: patternOf(file), expected: COMPATIBILITY_DATE})).toEqual(
    [],
  )
})

test('a cloudflare.config.ts on another date is flagged, and a commented line is not read', () => {
  const file = 'apps/a/cloudflare.config.ts'
  const findings = checkDate({
    file,
    text: CLOUDFLARE_CONFIG,
    pattern: patternOf(file),
    expected: '2026-12-01',
  })
  expect(findings).toEqual([
    expect.stringContaining(`${file}: compatibility date 2026-04-29 is not 2026-12-01`),
  ])
})

test('a cloudflare.config.ts that states the date for each mode is flagged', () => {
  // A mode that repeats the date would drift on the next move; the modes share
  // one literal instead.
  const file = 'apps/a/cloudflare.config.ts'
  const twice =
    "const a = {\n  compatibilityDate: 'x',\n}\nconst b = {\n  compatibilityDate: 'x',\n}\n"
  expect(checkDate({file, text: twice, pattern: patternOf(file), expected: 'x'})[0]).toContain(
    'found 2',
  )
})

test('a wrangler config at the repo date produces no findings', () => {
  const text = `compatibility_date = "${COMPATIBILITY_DATE}"\n`
  const file = 'apps/a/wrangler.toml'
  expect(checkDate({file, text, pattern: patternOf(file), expected: COMPATIBILITY_DATE})).toEqual(
    [],
  )
})

test('a TOML config on another date is flagged, and a commented line is not read', () => {
  const findings = checkDate({
    file: 'apps/a/wrangler.toml',
    text: TOML,
    pattern: patternOf('apps/a/wrangler.toml'),
    expected: '2026-12-01',
  })
  expect(findings).toHaveLength(1)
  expect(findings[0]).toStartWith(
    'apps/a/wrangler.toml: compatibility date 2026-04-29 is not 2026-12-01',
  )
})

test('a JSONC config on another date is flagged', () => {
  const findings = checkDate({
    file: 'b/wrangler.jsonc',
    text: JSONC,
    pattern: patternOf('b/wrangler.jsonc'),
    expected: '2026-12-01',
  })
  expect(findings).toHaveLength(1)
})

test('a config without a date, or with two, is flagged', () => {
  const pattern = patternOf('a/wrangler.toml')
  const none = checkDate({file: 'a/wrangler.toml', text: 'name = "a"\n', pattern, expected: 'x'})
  const two = checkDate({
    file: 'a/wrangler.toml',
    text: 'compatibility_date = "x"\ncompatibility_date = "x"\n',
    pattern,
    expected: 'x',
  })
  expect(none[0]).toContain('found 0')
  expect(two[0]).toContain('found 2')
})

test('only Worker configs and the listed mirrors have a pattern', () => {
  expect(datePattern('a/cloudflare.config.ts')).toBeDefined()
  expect(datePattern('a/wrangler.json')).toBeDefined()
  expect(datePattern('a/wrangler.jsonc')).toBeDefined()
  expect(datePattern('a/nuxt.config.ts')).toBeUndefined()
  expect(datePattern('a/not-wrangler.toml')).toBeUndefined()
  expect(datePattern('a/cloudflare.config.mjs')).toBeUndefined()
  for (const file of Object.keys(MIRRORS)) {
    expect(datePattern(file)).toBe(MIRRORS[file])
  }
})

test('the f311x mirrors read their date', () => {
  const alchemy = "return {\n  compatibility: {\n    date: '2026-05-01',\n    flags: [],\n  },\n}\n"
  const playwright = "const COMPAT_DATE = '2026-05-01'\n"
  const [alchemyFile, playwrightFile] = Object.keys(MIRRORS)
  for (const [file, text] of [
    [alchemyFile, alchemy],
    [playwrightFile, playwright],
  ] as const) {
    const pattern = MIRRORS[file]
    expect(checkDate({file, text, pattern, expected: '2026-05-01'})).toEqual([])
    expect(checkDate({file, text, pattern, expected: '2026-12-01'})).toHaveLength(1)
  }
})

test('a Worker without an exception expects the repo date', () => {
  expect(expectedDate('workspaces/web-apps/apps/djf.io/cloudflare.config.ts')).toBe(
    COMPATIBILITY_DATE,
  )
})

test('writeDate changes only the date and keeps comments and layout', () => {
  const pattern = patternOf('a/wrangler.toml')
  const written = writeDate({text: TOML, pattern, expected: '2026-12-01'})
  expect(written).toBe(TOML.replace('"2026-04-29"', '"2026-12-01"'))
  expect(
    checkDate({file: 'a/wrangler.toml', text: written, pattern, expected: '2026-12-01'}),
  ).toEqual([])
  const jsonc = writeDate({text: JSONC, pattern: patternOf('a/wrangler.jsonc'), expected: 'd'})
  expect(jsonc).toBe(JSONC.replace('2026-06-01', 'd'))
  const config = writeDate({
    text: CLOUDFLARE_CONFIG,
    pattern: patternOf('a/cloudflare.config.ts'),
    expected: '2026-12-01',
  })
  expect(config).toBe(CLOUDFLARE_CONFIG.replace("'2026-04-29'", "'2026-12-01'"))
})

test('a package.json without engines.node produces no findings', () => {
  expect(checkEngines({file: 'package.json', text: '{"name": "a"}'})).toEqual([])
  expect(checkEngines({file: 'package.json', text: '{"engines": {"vscode": "^1.90.0"}}'})).toEqual(
    [],
  )
})

test('a package.json with engines.node is flagged', () => {
  const findings = checkEngines({file: 'a/package.json', text: '{"engines": {"node": ">=24"}}'})
  expect(findings).toHaveLength(1)
  expect(findings[0]).toStartWith('a/package.json: declares engines.node')
})
