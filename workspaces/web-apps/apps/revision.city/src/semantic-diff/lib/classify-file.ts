export type FileClass = 'code' | 'test' | 'docs' | 'config'

interface FileClassRule {
  readonly fileClass: Exclude<FileClass, 'code'>
  readonly pathPattern: RegExp
}

// The first rule that matches wins.
const FILE_CLASS_RULES: readonly FileClassRule[] = [
  {fileClass: 'test', pathPattern: /(^|\/)(__tests__|tests?|e2e)\//},
  // In any path segment, so that the `*.test.ts-snapshots/` folders of Playwright are tests too.
  {fileClass: 'test', pathPattern: /\.(test|spec)\./},
  {fileClass: 'test', pathPattern: /_test\.(go|py)$/},
  {fileClass: 'test', pathPattern: /(^|\/)test_[^/]*\.py$/},
  {fileClass: 'test', pathPattern: /Test\.java$/},
  {fileClass: 'docs', pathPattern: /\.(md|mdx|rst)$/},
  {fileClass: 'config', pathPattern: /\.(json|jsonc|toml|yaml|yml|lock|txt)$/},
  {fileClass: 'config', pathPattern: /\.config\.[^/]+$/},
  {fileClass: 'config', pathPattern: /(^|\/)\.[^/]+$/},
]

export function classifyFile(path: string): FileClass {
  return FILE_CLASS_RULES.find(({pathPattern}) => pathPattern.test(path))?.fileClass ?? 'code'
}
