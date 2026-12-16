// GitHub highlights a code block whose info string is one of these GitHub Linguist names.
const EXTENSIONS_BY_LANGUAGE: Readonly<Record<string, readonly string[]>> = {
  typescript: ['ts', 'mts', 'cts'],
  tsx: ['tsx'],
  javascript: ['js', 'mjs', 'cjs', 'jsx'],
  json: ['json'],
  jsonc: ['jsonc'],
  yaml: ['yaml', 'yml'],
  toml: ['toml'],
  markdown: ['md', 'markdown'],
  mdx: ['mdx'],
  html: ['html', 'htm'],
  css: ['css'],
  scss: ['scss'],
  sass: ['sass'],
  astro: ['astro'],
  svelte: ['svelte'],
  vue: ['vue'],
  rust: ['rs'],
  python: ['py', 'pyi'],
  go: ['go'],
  java: ['java'],
  ruby: ['rb'],
  php: ['php'],
  c: ['c', 'h'],
  cpp: ['cc', 'cpp', 'cxx', 'hh', 'hpp', 'hxx'],
  zig: ['zig'],
  shell: ['sh', 'bash', 'zsh'],
  fish: ['fish'],
  sql: ['sql'],
  xml: ['xml', 'svg'],
  vim: ['vim'],
}

const LANGUAGE_BY_EXTENSION = new Map(
  Object.entries(EXTENSIONS_BY_LANGUAGE).flatMap(([language, extensions]) =>
    extensions.map((extension) => [extension, language] as const),
  ),
)

export function highlightLanguage(path: string): string | undefined {
  const fileName = path.slice(path.lastIndexOf('/') + 1)
  const dot = fileName.lastIndexOf('.')
  return dot <= 0 ? undefined : LANGUAGE_BY_EXTENSION.get(fileName.slice(dot + 1).toLowerCase())
}
