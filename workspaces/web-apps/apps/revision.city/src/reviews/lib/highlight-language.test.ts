import {expect, test} from 'vitest'
import {highlightLanguage} from './highlight-language'

test.each([
  {path: 'src/a.ts', language: 'typescript'},
  {path: 'src/view.test.tsx', language: 'tsx'},
  {path: 'src/types.d.ts', language: 'typescript'},
  {path: 'app.jsx', language: 'javascript'},
  {path: 'SRC/MAIN.RS', language: 'rust'},
  {path: '.config/mise.toml', language: 'toml'},
  {path: 'docs/v1.2/notes.md', language: 'markdown'},
])('highlightLanguage gives $path the language $language', ({path, language}) => {
  expect(highlightLanguage(path)).toBe(language)
})

test.each([
  {name: 'an extension that is not in the list', path: 'docs/notes.txt'},
  {name: 'no extension', path: 'bin/sh'},
  {name: 'a dot only at its start', path: 'home/.vim'},
  {name: 'a dot only at its end', path: 'src/ts.'},
  {name: 'its extension only on a folder', path: 'src.ts/readme'},
  {name: 'the name of an object property as its extension', path: 'a.constructor'},
  {name: 'the info string of a suggestion as its extension', path: 'a.suggestion'},
])('highlightLanguage gives no language to a path with $name', ({path}) => {
  expect(highlightLanguage(path)).toBeUndefined()
})
