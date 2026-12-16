import {expect, test} from 'vitest'

import {diffSymbols} from './diff-symbols'

test('names the changed function rather than the changed lines', async () => {
  const oldSource = 'export function greet(name) {\n  return name\n}\n'
  const newSource = "export function greet(name) {\n  return 'hi ' + name\n}\n"

  const diff = await diffSymbols({path: 'src/greet.ts', oldSource, newSource})

  expect(diff.language).toBe('typescript')
  expect(diff.changes).toMatchObject([{type: 'modified', qualifiedName: 'greet'}])
  expect(diff.summary.modified).toBe(1)
})

test('reports a pure reformat as no semantic change', async () => {
  const oldSource = 'export function greet(name) {\n  return name\n}\n'
  const newSource = 'export function greet(name) {\n\n      return name\n\n}\n'

  const diff = await diffSymbols({path: 'src/greet.ts', oldSource, newSource})

  expect(diff.changes).toEqual([])
})

test('reports a comment-only edit as no semantic change', async () => {
  const oldSource = 'export function greet() {\n  // old note\n  return 1\n}\n'
  const newSource = 'export function greet() {\n  // a completely different note\n  return 1\n}\n'

  const diff = await diffSymbols({path: 'src/greet.ts', oldSource, newSource})

  expect(diff.changes).toEqual([])
})

// Text that a node holds between its children is in no leaf, so each of these
// edits reports a row only because the hashes read that text and the shape.
test.each([
  {
    edit: 'a TypeScript template literal',
    path: 'src/greet.ts',
    oldSource: `export function greet() {\n  return \`hello \${name} there\`\n}\n`,
    newSource: `export function greet() {\n  return \`hello \${name} again\`\n}\n`,
    qualifiedName: 'greet',
  },
  {
    edit: 'a TypeScript string with an escape',
    path: 'src/greet.ts',
    oldSource: "export function greet() {\n  return 'hello\\nthere'\n}\n",
    newSource: "export function greet() {\n  return 'hello\\nagain'\n}\n",
    qualifiedName: 'greet',
  },
  {
    edit: 'a Python f-string',
    path: 'greet.py',
    oldSource: 'def greet():\n    return f"hello {name} there"\n',
    newSource: 'def greet():\n    return f"hello {name} again"\n',
    qualifiedName: 'greet',
  },
  {
    edit: 'a Python statement moved out of an if',
    path: 'greet.py',
    oldSource: 'def greet():\n    if name:\n        first()\n        second()\n',
    newSource: 'def greet():\n    if name:\n        first()\n    second()\n',
    qualifiedName: 'greet',
  },
  {
    edit: 'a PHP interpolated string',
    path: 'greet.php',
    oldSource: '<?php\nfunction greet() {\n  return "hello $name there";\n}\n',
    newSource: '<?php\nfunction greet() {\n  return "hello $name again";\n}\n',
    qualifiedName: 'greet',
  },
  {
    edit: 'a Rust string with an escape',
    path: 'src/greet.rs',
    oldSource: 'fn greet() {\n    let text = "hello\\nthere";\n}\n',
    newSource: 'fn greet() {\n    let text = "hello\\nagain";\n}\n',
    qualifiedName: 'greet',
  },
  {
    edit: 'a dropped Rust question mark',
    path: 'src/greet.rs',
    oldSource: 'fn greet() -> Result {\n    send()?;\n    Ok(())\n}\n',
    newSource: 'fn greet() -> Result {\n    send();\n    Ok(())\n}\n',
    qualifiedName: 'greet',
  },
  {
    edit: 'a C++ member access through a pointer',
    path: 'src/greet.cpp',
    oldSource: 'void greet() {\n  widget->render();\n}\n',
    newSource: 'void greet() {\n  widget.render();\n}\n',
    qualifiedName: 'greet',
  },
  {
    edit: 'a C++ string with an escape',
    path: 'src/greet.cpp',
    oldSource: 'void greet() {\n  text = "hello\\nthere";\n}\n',
    newSource: 'void greet() {\n  text = "hello\\nagain";\n}\n',
    qualifiedName: 'greet',
  },
  {
    edit: 'a CSS length',
    path: 'src/card.css',
    oldSource: '.card {\n  width: 700px;\n}\n',
    newSource: '.card {\n  width: 701px;\n}\n',
    qualifiedName: '.card',
  },
  {
    edit: 'an SCSS length',
    path: 'src/card.scss',
    oldSource: '.card {\n  width: 700px;\n}\n',
    newSource: '.card {\n  width: 701px;\n}\n',
    qualifiedName: '.card',
  },
])('reports an edit to $edit as modified', async ({path, oldSource, newSource, qualifiedName}) => {
  const diff = await diffSymbols({path, oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', qualifiedName}])
})

test.each([
  {
    edit: 'white space inside a template literal placeholder',
    path: 'src/greet.ts',
    oldSource: `export function greet() {\n  return \`hello \${name} there\`\n}\n`,
    newSource: `export function greet() {\n  return \`hello \${ name } there\`\n}\n`,
  },
  {
    edit: 'CRLF line endings',
    path: 'src/greet.ts',
    oldSource: 'export function greet() {\r\n  return 1\r\n}\r\n',
    newSource: 'export function greet() {\n  return 1\n}\n',
  },
  {
    edit: 'a Python indentation width',
    path: 'greet.py',
    oldSource: 'def greet():\n    if name:\n        first()\n',
    newSource: 'def greet():\n  if name:\n    first()\n',
  },
  {
    edit: 'a CSS reformat',
    path: 'src/card.css',
    oldSource: '.card {\n  width: 700px;\n}\n',
    newSource: '.card { width:   700px; }\n',
  },
])('reports $edit as no semantic change', async ({path, oldSource, newSource}) => {
  const diff = await diffSymbols({path, oldSource, newSource})

  expect(diff.changes).toEqual([])
})

test('reports a Markdown heading with new text as added and deleted, not renamed', async () => {
  const oldSource = '# Guide\n\n## Install\n\nRun it.\n'
  const newSource = '# Guide\n\n## License\n\nRun it.\n'

  const diff = await diffSymbols({path: 'README.md', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'added', qualifiedName: 'License'},
    {type: 'deleted', qualifiedName: 'Install'},
  ])
})

test('follows a method renamed inside its class', async () => {
  const oldSource = 'export class Widget {\n  render() {\n    return 1\n  }\n}\n'
  const newSource = 'export class Widget {\n  draw() {\n    return 1\n  }\n}\n'

  const diff = await diffSymbols({path: 'src/widget.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'renamed', qualifiedName: 'Widget.draw', previousQualifiedName: 'Widget.render'},
  ])
})

const METHOD_NAMES = ['alpha', 'beta', 'gamma', 'delta', 'epsilon']

interface ClassSourceParams {
  name: string
  editedMethod?: string
}

function classSource({name, editedMethod}: ClassSourceParams): string {
  const methods = METHOD_NAMES.map((method, index) => {
    const edit = method === editedMethod ? ' + 1' : ''
    return `  ${method}(value) {\n    return compute(value, ${index}, options)${edit}\n  }\n`
  })
  return `export class ${name} {\n${methods.join('')}}\n`
}

test('reports a renamed class once, not once more per untouched method', async () => {
  const diff = await diffSymbols({
    path: 'src/foo.ts',
    oldSource: classSource({name: 'Foo'}),
    newSource: classSource({name: 'Bar'}),
  })

  expect(diff.changes).toMatchObject([
    {type: 'renamed', qualifiedName: 'Bar', previousQualifiedName: 'Foo'},
  ])
  expect(diff.changes).toHaveLength(1)
})

test('reports a renamed class and its edited method, not its untouched methods', async () => {
  const diff = await diffSymbols({
    path: 'src/foo.ts',
    oldSource: classSource({name: 'Foo'}),
    newSource: classSource({name: 'Bar', editedMethod: 'gamma'}),
  })

  expect(diff.changes).toMatchObject([
    {type: 'modified', qualifiedName: 'Bar.gamma', previousQualifiedName: 'Foo.gamma'},
    {type: 'renamed', qualifiedName: 'Bar', previousQualifiedName: 'Foo'},
  ])
  expect(diff.changes).toHaveLength(2)
})

test('reports a renamed JSON key once, not once more per key inside it', async () => {
  const versions =
    '{"a": "1.0.0", "b": "2.0.0", "c": "3.0.0", "d": "4.0.0", "e": "5.0.0", "f": "6.0.0"}'
  const diff = await diffSymbols({
    path: 'package.json',
    oldSource: `{"name": "app", "devDependencies": ${versions}}\n`,
    newSource: `{"name": "app", "dependencies": ${versions}}\n`,
  })

  expect(diff.changes).toMatchObject([
    {type: 'renamed', qualifiedName: 'dependencies', previousQualifiedName: 'devDependencies'},
  ])
  expect(diff.changes).toHaveLength(1)
})

function rustStructSource(name: string): string {
  return (
    `struct ${name} {\n    a: u32,\n}\n` +
    `impl ${name} {\n    fn get(&self) -> u32 {\n        self.a + compute(1, 2, 3)\n    }\n}\n`
  )
}

test('keeps the members of a renamed Rust struct and its impl apart', async () => {
  const diff = await diffSymbols({
    path: 'src/foo.rs',
    oldSource: rustStructSource('Foo'),
    newSource: rustStructSource('Bar'),
  })

  expect(diff.changes.map((change) => [change.type, change.qualifiedName])).toEqual([
    ['renamed', 'Bar'],
    ['renamed', 'Bar'],
  ])
})

// The same shape alone is no rename: these pairs share a skeleton but not a body.
test.each([
  {
    pair: 'unrelated functions',
    path: 'src/store.ts',
    oldSource: 'export function load() {\n  return fetchUser(id, options)\n}\n',
    newSource: 'export function save() {\n  return storeItem(key, value)\n}\n',
  },
  {
    pair: 'unrelated CSS rules',
    path: 'src/card.css',
    oldSource: '.card {\n  color: red;\n  width: auto;\n}\n',
    newSource: '.panel {\n  border: none;\n  height: inherit;\n}\n',
  },
  {
    pair: 'unrelated JSON keys',
    path: 'data.json',
    oldSource: '{"alpha": [1, 2, 3, 4, 5]}\n',
    newSource: '{"beta": [6, 7, 8, 9, 10]}\n',
  },
  {
    pair: 'a renamed method with a rewritten body',
    path: 'src/widget.ts',
    oldSource: 'export class Widget {\n  render() {\n    return paint(canvas, frame)\n  }\n}\n',
    newSource: 'export class Widget {\n  draw() {\n    return measure(bounds, scale)\n  }\n}\n',
  },
])('reports $pair as added and deleted, not renamed', async ({path, oldSource, newSource}) => {
  const diff = await diffSymbols({path, oldSource, newSource})

  expect(diff.changes.map((change) => change.type)).toEqual(['added', 'deleted'])
})

test('pairs each renamed function with its own body when the order also changed', async () => {
  const oldSource =
    'export function alpha() {\n  return first(one, two)\n}\n' +
    'export function beta() {\n  return second(three, four)\n}\n'
  const newSource =
    'export function gamma() {\n  return second(three, four)\n}\n' +
    'export function delta() {\n  return first(one, two)\n}\n'

  const diff = await diffSymbols({path: 'src/steps.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'renamed', qualifiedName: 'gamma', previousQualifiedName: 'beta'},
    {type: 'renamed', qualifiedName: 'delta', previousQualifiedName: 'alpha'},
  ])
})

test('marks a renamed function whose body was also edited', async () => {
  const oldSource =
    'export function greet(name, title) {\n  const text = format(title, name)\n  return print(text, options)\n}\n'
  const newSource =
    'export function welcome(name, title) {\n  const text = format(title, name)\n  return print(text, settings)\n}\n'

  const diff = await diffSymbols({path: 'src/greet.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'renamed', qualifiedName: 'welcome', previousQualifiedName: 'greet', bodyChanged: true},
  ])
})

test('does not mark a pure rename as a body edit', async () => {
  const oldSource = 'export function greet(name) {\n  return print(format(name), options)\n}\n'
  const newSource = 'export function welcome(name) {\n  return print(format(name), options)\n}\n'

  const diff = await diffSymbols({path: 'src/greet.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'renamed', previousQualifiedName: 'greet'}])
  expect(diff.changes[0]).not.toHaveProperty('bodyChanged')
})

const CART_TOTAL =
  'const total = items.reduce((sum, item) => sum + item.price, 0)\n  return total * rate'
const LOG_LINE =
  "const line = level + ': ' + message\n  console.log(line, new Date().toISOString())"

// An added change reads the new symbol, a deleted change the old one, and the
// other changes read both: one exported side is enough.
test('marks each type of change as exported when its old or its new symbol is', async () => {
  const oldSource = [
    'export function edited() {\n  return 1\n}',
    'function helper() {\n  return 1\n}',
    "export function gone() {\n  throw new Error('gone')\n}",
    'function dropped(left, right) {\n  return left > right\n}',
    `function sum(items, rate) {\n  ${CART_TOTAL}\n}`,
    `function log(level, message) {\n  ${LOG_LINE}\n}`,
    `export class Cart {\n  total(items, rate) {\n    ${CART_TOTAL}\n  }\n}`,
    'class Basket {}',
    `class Logger {\n  write(level, message) {\n    ${LOG_LINE}\n  }\n}`,
    'class Output {}',
  ].join('\n')
  const newSource = [
    'export function edited() {\n  return 2\n}',
    'function helper() {\n  return 2\n}',
    'export function fresh(url) {\n  return fetch(url)\n}',
    'function local(path) {\n  return read(path)\n}',
    `export function add(items, rate) {\n  ${CART_TOTAL}\n}`,
    `function print(level, message) {\n  ${LOG_LINE}\n}`,
    'export class Cart {}',
    `class Basket {\n  total(items, rate) {\n    ${CART_TOTAL}\n  }\n}`,
    'class Logger {}',
    `class Output {\n  write(level, message) {\n    ${LOG_LINE}\n  }\n}`,
  ].join('\n')

  const diff = await diffSymbols({path: 'src/cart.ts', oldSource, newSource})

  expect(
    diff.changes.map(({type, qualifiedName, isExported}) => ({type, qualifiedName, isExported})),
  ).toEqual([
    {type: 'added', qualifiedName: 'fresh', isExported: true},
    {type: 'added', qualifiedName: 'local', isExported: false},
    {type: 'modified', qualifiedName: 'edited', isExported: true},
    {type: 'modified', qualifiedName: 'helper', isExported: false},
    {type: 'renamed', qualifiedName: 'add', isExported: true},
    {type: 'renamed', qualifiedName: 'print', isExported: false},
    {type: 'moved', qualifiedName: 'Basket.total', isExported: true},
    {type: 'moved', qualifiedName: 'Output.write', isExported: false},
    {type: 'deleted', qualifiedName: 'gone', isExported: true},
    {type: 'deleted', qualifiedName: 'dropped', isExported: false},
  ])
})

test('gives no export mark to a change in a language with no export rule', async () => {
  const oldSource = '.card {\n  width: 700px;\n}\n'
  const newSource = '.card {\n  width: 701px;\n}\n'

  const diff = await diffSymbols({path: 'src/card.css', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', qualifiedName: '.card'}])
  expect(diff.changes[0]).not.toHaveProperty('isExported')
})

const LOAD_FUNCTION = 'function load() {\n  return 1\n}\n'
const SAVE_FUNCTION = 'function save() {\n  return 2\n}\n'

// In TypeScript the `export` keyword and the export list are outside the
// tokens of the symbol, so only the export mark tells the two revisions apart.
const EXPORT_FORMS = [
  {form: 'export function', without: LOAD_FUNCTION, with: `export ${LOAD_FUNCTION}`},
  {form: 'export const', without: 'const load = 1\n', with: 'export const load = 1\n'},
  {
    form: 'export class',
    without: 'class load {\n  run() {}\n}\n',
    with: 'export class load {\n  run() {}\n}\n',
  },
  {
    form: 'an export list',
    without: `${LOAD_FUNCTION}${SAVE_FUNCTION}export {save}\n`,
    with: `${LOAD_FUNCTION}${SAVE_FUNCTION}export {load, save}\n`,
  },
  {
    form: 'export default function',
    without: LOAD_FUNCTION,
    with: `export default ${LOAD_FUNCTION}`,
  },
]

test.each(EXPORT_FORMS)(
  'reports a TypeScript symbol that gained or lost $form as modified',
  async ({without, with: exported}) => {
    const gained = await diffSymbols({path: 'src/load.ts', oldSource: without, newSource: exported})
    const lost = await diffSymbols({path: 'src/load.ts', oldSource: exported, newSource: without})

    expect(gained.changes).toEqual([
      expect.objectContaining({type: 'modified', qualifiedName: 'load', exportChange: 'gained'}),
    ])
    expect(lost.changes).toEqual([
      expect.objectContaining({type: 'modified', qualifiedName: 'load', exportChange: 'lost'}),
    ])
  },
)

test('gives a symbol that only gained its export both ranges and both declarations', async () => {
  const diff = await diffSymbols({
    path: 'src/load.ts',
    oldSource: LOAD_FUNCTION,
    newSource: `export ${LOAD_FUNCTION}`,
  })

  expect(diff.changes).toEqual([
    {
      type: 'modified',
      kind: 'function',
      name: 'load',
      qualifiedName: 'load',
      oldRange: {startLine: 1, endLine: 3},
      newRange: {startLine: 1, endLine: 3},
      isExported: true,
      exportChange: 'gained',
      oldDeclaration: 'function load()',
      newDeclaration: 'function load()',
    },
  ])
})

test('reports no change for an exported function that did not change', async () => {
  const oldSource = `export function keep() {\n  return 1\n}\nexport ${SAVE_FUNCTION}${LOAD_FUNCTION}`
  const newSource = oldSource
    .replace('return 2', 'return 3')
    .replace(LOAD_FUNCTION, `export ${LOAD_FUNCTION}`)

  const diff = await diffSymbols({path: 'src/load.ts', oldSource, newSource})

  expect(
    diff.changes.map(({qualifiedName, exportChange}) => ({qualifiedName, exportChange})),
  ).toEqual([
    {qualifiedName: 'save', exportChange: undefined},
    {qualifiedName: 'load', exportChange: 'gained'},
  ])
})

const CART_CLASS = [
  'class Cart {',
  '  add() {\n    return 1\n  }',
  '  remove() {\n    return 2\n  }',
  '  clear() {\n    return 3\n  }',
  '}\n',
].join('\n')

test('reports a class that gained its export once, not once more per method', async () => {
  const diff = await diffSymbols({
    path: 'src/cart.ts',
    oldSource: CART_CLASS,
    newSource: `export ${CART_CLASS}`,
  })

  expect(diff.changes).toEqual([
    expect.objectContaining({type: 'modified', qualifiedName: 'Cart', exportChange: 'gained'}),
  ])
})

test('marks an edited method of a class that gained its export', async () => {
  const diff = await diffSymbols({
    path: 'src/cart.ts',
    oldSource: CART_CLASS,
    newSource: `export ${CART_CLASS.replace('return 2', 'return 20')}`,
  })

  expect(
    diff.changes.map(({type, qualifiedName, exportChange}) => ({
      type,
      qualifiedName,
      exportChange,
    })),
  ).toEqual([
    {type: 'modified', qualifiedName: 'Cart', exportChange: 'gained'},
    {type: 'modified', qualifiedName: 'Cart.remove', exportChange: 'gained'},
  ])
})

test('reports an edited function that lost its export as one modified change', async () => {
  const diff = await diffSymbols({
    path: 'src/load.ts',
    oldSource: `export ${LOAD_FUNCTION}`,
    newSource: LOAD_FUNCTION.replace('return 1', 'return 2'),
  })

  expect(diff.changes).toEqual([
    expect.objectContaining({type: 'modified', qualifiedName: 'load', exportChange: 'lost'}),
  ])
  expect(diff.changes[0]).not.toHaveProperty('bodyChanged')
})

// Here the export mark is in the code of the symbol, so the change was there
// before. The field says in which direction the mark went.
test.each([
  {
    language: 'Rust',
    path: 'src/load.rs',
    oldSource: 'fn load() -> u32 {\n  1\n}\n',
    newSource: 'pub fn load() -> u32 {\n  1\n}\n',
    expected: {type: 'modified', qualifiedName: 'load', exportChange: 'gained'},
  },
  {
    language: 'Go',
    path: 'load.go',
    oldSource: 'package p\n\nfunc load() int {\n\treturn 1\n}\n',
    newSource: 'package p\n\nfunc Load() int {\n\treturn 1\n}\n',
    expected: {type: 'renamed', qualifiedName: 'Load', exportChange: 'gained'},
  },
  {
    language: 'Python',
    path: 'load.py',
    oldSource: 'def load():\n    return 1\n',
    newSource: 'def _load():\n    return 1\n',
    expected: {type: 'renamed', qualifiedName: '_load', exportChange: 'lost'},
  },
  {
    language: 'Java',
    path: 'Store.java',
    oldSource: 'public class Store {\n  void load() {\n    run();\n  }\n}\n',
    newSource: 'public class Store {\n  public void load() {\n    run();\n  }\n}\n',
    expected: {type: 'modified', qualifiedName: 'Store.load', exportChange: 'gained'},
  },
])('says in which direction the $language export mark went', async (example) => {
  const {path, oldSource, newSource, expected} = example

  const diff = await diffSymbols({path, oldSource, newSource})

  expect(diff.changes).toEqual([expect.objectContaining(expected)])
})

// C has no export rule, so `static` makes a plain modified change.
test('gives no export change in a language with no export rule', async () => {
  const diff = await diffSymbols({
    path: 'src/load.c',
    oldSource: 'static int load(void) {\n  return 1;\n}\n',
    newSource: 'int load(void) {\n  return 1;\n}\n',
  })

  expect(diff.changes).toEqual([
    {
      type: 'modified',
      kind: 'function',
      name: 'load',
      qualifiedName: 'load',
      oldRange: {startLine: 1, endLine: 3},
      newRange: {startLine: 1, endLine: 3},
      oldDeclaration: 'static int load(void)',
      newDeclaration: 'int load(void)',
    },
  ])
})

test('reports a Java field value edit as a modified field, not a rename', async () => {
  const oldSource = 'class A {\n  static final int MAX = 1;\n}\n'
  const newSource = 'class A {\n  static final int MAX = 2;\n}\n'

  const diff = await diffSymbols({path: 'src/A.java', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', kind: 'field', qualifiedName: 'A.MAX'}])
})

test('names a Go method by its receiver type', async () => {
  const oldSource =
    'package m\n\nfunc (a A) String() string {\n\treturn "a"\n}\n\nfunc (b B) String() string {\n\treturn "b"\n}\n'
  const newSource = oldSource.replace('"b"', '"bee"')

  const diff = await diffSymbols({path: 'm.go', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'modified', kind: 'method', qualifiedName: 'B.String'},
  ])
})

test.each([
  {
    change: 'prototype',
    oldSource: 'int add(int a, int b);\n',
    newSource: 'long add(long a, long b);\n',
    kind: 'function',
    qualifiedName: 'add',
  },
  {
    change: 'global',
    oldSource: 'static int counter = 0;\n',
    newSource: 'static int counter = 1;\n',
    kind: 'variable',
    qualifiedName: 'counter',
  },
  {
    change: 'macro',
    oldSource: '#define LIMIT 10\n',
    newSource: '#define LIMIT 20\n',
    kind: 'macro',
    qualifiedName: 'LIMIT',
  },
])(
  'reports a changed C $change as one modified row',
  async ({oldSource, newSource, kind, qualifiedName}) => {
    const diff = await diffSymbols({path: 'limits.c', oldSource, newSource})

    expect(diff.changes).toMatchObject([{type: 'modified', kind, qualifiedName}])
    expect(diff.changes).toHaveLength(1)
  },
)

test('reports a changed C include as no row', async () => {
  const diff = await diffSymbols({
    path: 'main.c',
    oldSource: '#include <stdio.h>\n',
    newSource: '#include <stdlib.h>\n',
  })

  expect(diff.changes).toEqual([])
})

test('reports a changed C local declaration against its function only', async () => {
  const oldSource = 'int main(void) {\n  int local = 1;\n  return local;\n}\n'
  const newSource = oldSource.replace('= 1', '= 2')

  const diff = await diffSymbols({path: 'main.c', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', kind: 'function', qualifiedName: 'main'}])
  expect(diff.changes).toHaveLength(1)
})

test('reports a body edit of a C function that has a prototype against the definition', async () => {
  const oldSource = 'int add(int a, int b);\n\nint add(int a, int b) {\n  return a + b;\n}\n'
  const newSource = oldSource.replace('a + b', 'b + a')

  const diff = await diffSymbols({path: 'add.c', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', kind: 'function', qualifiedName: 'add#2'}])
  expect(diff.changes).toHaveLength(1)
})

test('names the dependency that changed in a manifest', async () => {
  const oldSource = '{"dependencies": {"react": "18.0.0", "zod": "4.0.0"}}'
  const newSource = '{"dependencies": {"react": "19.0.0", "zod": "4.0.0"}}'

  const diff = await diffSymbols({path: 'package.json', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', qualifiedName: 'dependencies.react'}])
})

test('names the default export of a config file when its options change', async () => {
  const oldSource = 'export default defineConfig({server: {port: 3000}})\n'
  const newSource = 'export default defineConfig({server: {port: 4000}})\n'

  const diff = await diffSymbols({path: 'vite.config.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'modified', kind: 'constant', qualifiedName: 'default'},
  ])
})

// A decorator or attribute is part of the declaration it marks, so its edit
// goes to that declaration and not to the enclosing class, impl or file.
test.each([
  {
    edit: 'a Python route decorator',
    path: 'app.py',
    oldSource: "@app.route('/users')\ndef users():\n    return 1\n",
    newSource: "@app.route('/accounts')\ndef users():\n    return 1\n",
    change: ['function', 'users'],
  },
  {
    edit: 'a new Python decorator',
    path: 'fixtures.py',
    oldSource: 'def client():\n    return 1\n',
    newSource: '@fixture\ndef client():\n    return 1\n',
    change: ['function', 'client'],
  },
  {
    edit: 'a Python method decorator',
    path: 'shapes.py',
    oldSource: 'class Shape:\n    def area(self):\n        return 1\n',
    newSource: 'class Shape:\n    @property\n    def area(self):\n        return 1\n',
    change: ['function', 'Shape.area'],
  },
  {
    edit: 'a Rust derive attribute',
    path: 'src/point.rs',
    oldSource: '#[derive(Debug)]\nstruct Point {\n    x: u8,\n}\n',
    newSource: '#[derive(Debug, Clone, Serialize)]\nstruct Point {\n    x: u8,\n}\n',
    change: ['struct', 'Point'],
  },
  {
    edit: 'a Rust attribute on an impl method',
    path: 'src/point.rs',
    oldSource: 'impl Point {\n    fn norm() {}\n}\n',
    newSource: 'impl Point {\n    #[inline]\n    fn norm() {}\n}\n',
    change: ['function', 'Point.norm'],
  },
  {
    edit: 'a TypeScript decorator ahead of export',
    path: 'src/app.component.ts',
    oldSource: "@Component({selector: 'app'})\nexport class App {}\n",
    newSource: "@Component({selector: 'root'})\nexport class App {}\n",
    change: ['class', 'App'],
  },
  {
    edit: 'a TypeScript decorator after export',
    path: 'src/app.component.ts',
    oldSource: "export @Component({selector: 'app'}) class App {}\n",
    newSource: "export @Component({selector: 'root'}) class App {}\n",
    change: ['class', 'App'],
  },
  {
    edit: 'a TypeScript method decorator',
    path: 'src/users.controller.ts',
    oldSource: "@Controller()\nexport class Users {\n  @Get('list')\n  list() {}\n}\n",
    newSource: "@Controller()\nexport class Users {\n  @Get('all')\n  list() {}\n}\n",
    change: ['method', 'Users.list'],
  },
  {
    edit: 'a body in a decorated exported class',
    path: 'src/users.controller.ts',
    oldSource: '@Controller()\nexport class Users {\n  list() {\n    return 1\n  }\n}\n',
    newSource: '@Controller()\nexport class Users {\n  list() {\n    return 2\n  }\n}\n',
    change: ['method', 'Users.list'],
  },
  {
    edit: 'a decorator of a class ahead of an exported class',
    path: 'src/models.ts',
    oldSource: '@Model()\nclass Draft {}\nexport class Post {}\n',
    newSource: '@Model({table: true})\nclass Draft {}\nexport class Post {}\n',
    change: ['class', 'Draft'],
  },
])('reports an edit to $edit against $change', async ({path, oldSource, newSource, change}) => {
  const diff = await diffSymbols({path, oldSource, newSource})

  expect(diff.changes.map((entry) => [entry.type, entry.kind, entry.qualifiedName])).toEqual([
    ['modified', ...change],
  ])
})

test('reports only the symbol that changed, not the ones enclosing it', async () => {
  const oldSource = 'export class Widget {\n  render() {\n    return 1\n  }\n}\n'
  const newSource = 'export class Widget {\n  render() {\n    return 2\n  }\n}\n'

  const diff = await diffSymbols({path: 'src/widget.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', qualifiedName: 'Widget.render'}])
})

test('reports a new struct parameter as a change to its function only', async () => {
  const oldSource = 'void handle(int code) {\n  use(code);\n}\n'
  const newSource = 'void handle(int code, struct request *req) {\n  use(code);\n}\n'

  const diff = await diffSymbols({path: 'src/handle.c', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'modified', kind: 'function', qualifiedName: 'handle'},
  ])
})

// The cspell.jsonc shape that once cascaded: objects in an array all carry the
// same keys, so their symbols collide on qualified name and an insertion used
// to shift every later sibling's ordinal into a bogus modified row.
test('reports an array insertion as one edit per array, not a cascade', async () => {
  const oldSource = `{
  "dictionaries": ["dns", "ics", "licenses"],
  "dictionaryDefinitions": [
    {"name": "dns", "path": "dns.txt"},
    {"name": "licenses", "path": "licenses.txt"},
    {"name": "pierre", "path": "pierre.txt"}
  ],
  "words": ["burndown", "codegen", "frontmatter"]
}`
  const newSource = `{
  "dictionaries": ["dns", "ics", "lezer", "licenses"],
  "dictionaryDefinitions": [
    {"name": "dns", "path": "dns.txt"},
    {"name": "lezer", "path": "lezer.txt"},
    {"name": "licenses", "path": "licenses.txt"},
    {"name": "pierre", "path": "pierre.txt"}
  ],
  "words": ["burndown", "ciphertext", "codegen", "frontmatter"]
}`

  const diff = await diffSymbols({path: '.config/cspell.json', oldSource, newSource})

  expect(diff.changes.map((change) => `${change.type}:${change.qualifiedName}`)).toEqual([
    'modified:dictionaries',
    'modified:dictionaryDefinitions',
    'modified:words',
  ])
  const definitions = diff.changes.find(
    (change) => change.qualifiedName === 'dictionaryDefinitions',
  )
  expect(definitions?.detail).toMatchObject({
    lengthBefore: 3,
    lengthAfter: 4,
    edits: [{type: 'inserted', index: 1, preview: '{"name": "lezer", "path": "lezer.txt"}'}],
  })
  const words = diff.changes.find((change) => change.qualifiedName === 'words')
  expect(words?.detail?.edits).toMatchObject([
    {type: 'inserted', index: 1, preview: '"ciphertext"'},
  ])
})

test('blames the edited overload, not the one after the deleted overload', async () => {
  const oldSource = [
    'class Parser {',
    '  Node parse(String input) { return read(input); }',
    '  Node parse(int input) { return read(input); }',
    '  Node[] parse(String[] input, Options options) { return readAll(input, options); }',
    '}',
    '',
  ].join('\n')
  const newSource = [
    'class Parser {',
    '  Node parse(String input) { return read(input); }',
    '  Node[] parse(String[] input, Options options) { return readAll(input, options, true); }',
    '}',
    '',
  ].join('\n')

  const diff = await diffSymbols({path: 'Parser.java', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'modified', qualifiedName: 'Parser.parse#2', oldRange: {startLine: 4}},
    {type: 'deleted', qualifiedName: 'Parser.parse#2', oldRange: {startLine: 3}},
  ])
  expect(diff.changes[0]).not.toHaveProperty('previousQualifiedName')
})

const PARSE_IMPLEMENTATION = [
  'export function parse(input: unknown) {',
  '  return read(input)',
  '}',
  '',
]

test('reports a change in TypeScript overload order as one row for the group', async () => {
  const oldSource = [
    'export function parse(input: string): Node',
    'export function parse(input: number): Node',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')
  const newSource = [
    'export function parse(input: number): Node',
    'export function parse(input: string): Node',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {
      type: 'modified',
      qualifiedName: 'parse',
      newRange: {startLine: 1, endLine: 2},
      detail: {
        lengthBefore: 2,
        lengthAfter: 2,
        item: 'overload',
        edits: [
          {type: 'deleted', index: 1, preview: 'export function parse(input: number): Node'},
          {
            type: 'inserted',
            index: 0,
            preview: 'export function parse(input: number): Node',
            aheadOf: ['export function parse(input: string): Node'],
          },
        ],
      },
    },
  ])
})

test('marks the group row of exported TypeScript overloads as exported', async () => {
  const oldSource = [
    'export function parse(input: string): Node',
    'export function parse(input: number): Node',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')
  const newSource = [
    'export function parse(input: number): Node',
    'export function parse(input: string): Node',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([{detail: {item: 'overload'}, isExported: true}])
})

const EXPORTED_PARSE_OVERLOADS = [
  'export function parse(input: string): Node',
  'export function parse(input: number): Node',
  ...PARSE_IMPLEMENTATION,
]

test('reports TypeScript overloads that only lost their export as one row for the group', async () => {
  const oldSource = EXPORTED_PARSE_OVERLOADS.join('\n')
  const newSource = oldSource.replaceAll('export ', '')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toEqual([
    {
      type: 'modified',
      kind: 'function',
      name: 'parse',
      qualifiedName: 'parse',
      oldRange: {startLine: 1, endLine: 2},
      newRange: {startLine: 1, endLine: 2},
      isExported: true,
      exportChange: 'lost',
    },
    expect.objectContaining({qualifiedName: 'parse#3', exportChange: 'lost'}),
  ])
})

test('reports a class that gained its export once, not once more for its overloads', async () => {
  const methods = ['parse(input: string): Node', 'parse(input: number): Node', 'parse(input) {}']
  const oldSource = `class Parser {\n  ${methods.join('\n  ')}\n}\n`

  const diff = await diffSymbols({
    path: 'src/parse.ts',
    oldSource,
    newSource: `export ${oldSource}`,
  })

  expect(diff.changes).toEqual([
    expect.objectContaining({qualifiedName: 'Parser', exportChange: 'gained'}),
  ])
})

test('says when TypeScript overloads in a new order also lost their export', async () => {
  const [first, second, ...implementation] = EXPORTED_PARSE_OVERLOADS
  const oldSource = EXPORTED_PARSE_OVERLOADS.join('\n')
  const newSource = [second, first, ...implementation].join('\n').replaceAll('export ', '')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {qualifiedName: 'parse', detail: {item: 'overload'}, exportChange: 'lost'},
    {qualifiedName: 'parse#3', exportChange: 'lost'},
  ])
})

test('reports removed and edited TypeScript overloads in the group row', async () => {
  const oldSource = [
    'export function parse(input: string): Node',
    'export function parse(input: number): Node',
    'export function parse(input: string[]): Node[]',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')
  const newSource = [
    'export function parse(input: string): Node',
    'export function parse(input: readonly string[]): Node[]',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toHaveLength(1)
  expect(diff.changes[0].detail?.edits).toMatchObject([
    {type: 'deleted', index: 1, preview: 'export function parse(input: number): Node'},
    {type: 'deleted', index: 2, preview: 'export function parse(input: string[]): Node[]'},
    {
      type: 'inserted',
      index: 1,
      preview: 'export function parse(input: readonly string[]): Node[]',
    },
  ])
  expect(diff.changes[0].detail?.edits[2]).not.toHaveProperty('aheadOf')
})

function pythonStub(type: string): string[] {
  return ['@overload', `def parse(value: ${type}) -> Node: ...`]
}

test('reports a change in Python overload order as one row for the group', async () => {
  const implementation = ['def parse(value):', '    return read(value)', '']
  const oldSource = [...pythonStub('str'), ...pythonStub('int'), ...implementation].join('\n')
  const newSource = [...pythonStub('int'), ...pythonStub('str'), ...implementation].join('\n')

  const diff = await diffSymbols({path: 'parse.py', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {
      type: 'modified',
      qualifiedName: 'parse',
      detail: {
        item: 'overload',
        edits: [
          {type: 'deleted', index: 1, preview: 'def parse(value: int) -> Node: ...'},
          {
            type: 'inserted',
            index: 0,
            preview: 'def parse(value: int) -> Node: ...',
            aheadOf: ['def parse(value: str) -> Node: ...'],
          },
        ],
      },
    },
  ])
})

function multiLineSignature(type: string): string[] {
  return ['export function parse(', `  input: ${type},`, '  options?: ParseOptions', '): Node']
}

test('shows a TypeScript overload over several lines on one line', async () => {
  const implementation = [
    'export function parse(',
    '  input: unknown,',
    ') {',
    '  return read(input)',
    '}',
    '',
  ]
  const oldSource = [...multiLineSignature('string'), ...implementation].join('\n')
  const newSource = [
    ...multiLineSignature('number'),
    ...multiLineSignature('string'),
    ...implementation,
  ].join('\n')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {
      qualifiedName: 'parse',
      detail: {
        lengthBefore: 1,
        lengthAfter: 2,
        edits: [
          {
            type: 'inserted',
            preview: 'export function parse(input: number, options?: ParseOptions): Node',
            aheadOf: ['export function parse(input: string, options?: ParseOptions): Node'],
          },
        ],
      },
    },
  ])
})

test('keeps the row of an overload implementation whose body changed', async () => {
  const signatures = [
    'export function parse(input: string): Node',
    'export function parse(input: number): Node',
  ]
  const oldSource = [...signatures, ...PARSE_IMPLEMENTATION].join('\n')
  const newSource = [
    ...signatures,
    'export function parse(input: unknown) {',
    '  return read(input, true)',
    '}',
    '',
  ].join('\n')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', qualifiedName: 'parse#3'}])
  expect(diff.changes[0]).not.toHaveProperty('detail')
})

test('reports no row when Java overloads only change order', async () => {
  const first = '  Node parse(String input) { return read(input); }'
  const second = '  Node parse(int input) { return read(input); }'
  const oldSource = ['class Parser {', first, second, '}', ''].join('\n')
  const newSource = ['class Parser {', second, first, '}', ''].join('\n')

  const diff = await diffSymbols({path: 'Parser.java', oldSource, newSource})

  expect(diff.changes).toEqual([])
})

test('blames the edited workflow step, not the one after the deleted step', async () => {
  const oldSource = [
    'steps:',
    '  - name: Install',
    '    run: bun install',
    '  - name: Format',
    '    run: bun run format',
    '  - name: Lint',
    '    run: bun run lint',
    '',
  ].join('\n')
  const newSource = [
    'steps:',
    '  - name: Install',
    '    run: bun install',
    '  - name: Lint',
    '    run: bun run lint --max-warnings 0',
    '',
  ].join('\n')

  const diff = await diffSymbols({path: '.github/workflows/ci.yml', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'modified', qualifiedName: 'steps'},
    {type: 'modified', qualifiedName: 'steps.run#2', oldRange: {startLine: 7}},
    {type: 'deleted', qualifiedName: 'steps.name#2', oldRange: {startLine: 4}},
    {type: 'deleted', qualifiedName: 'steps.run#2', oldRange: {startLine: 5}},
  ])
})

test('keeps a number that the author wrote in a heading as part of its name', async () => {
  const oldSource = '# Notes\n\n## Verified on Depot (PR #406)\n\nFirst.\n'
  const newSource = '# Notes\n\n## Verified on Depot (PR #407)\n\nFirst.\n'

  const diff = await diffSymbols({path: 'docs/notes.md', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {
      type: 'renamed',
      qualifiedName: 'Verified on Depot (PR #407)',
      previousQualifiedName: 'Verified on Depot (PR #406)',
    },
  ])
})

test('reports an added test once, not once per local inside its callback', async () => {
  const oldSource = "test('first', () => {\n  const value = 1\n  expect(value).toBe(1)\n})\n"
  const newSource = `${oldSource}test('second', () => {\n  const other = 2\n  expect(other).toBe(2)\n})\n`

  const diff = await diffSymbols({path: 'src/example.test.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([
    {type: 'added', kind: 'call', qualifiedName: "test('second')"},
  ])
})

test('reports an unknown extension as an unsupported language', async () => {
  const diff = await diffSymbols({path: 'notes.bin', oldSource: 'a', newSource: 'b'})

  expect(diff).toEqual({
    path: 'notes.bin',
    language: null,
    changes: [],
    summary: {added: 0, deleted: 0, modified: 0, moved: 0, renamed: 0},
  })
})

test('declines to report on a file with more symbols than the cap', async () => {
  const entries = Array.from({length: 2500}, (_, index) => `"key${index}": ${index}`).join(',')
  const oldSource = `{${entries}}`
  const newSource = `{${entries.replace('"key0": 0', '"key0": 99')}}`

  const diff = await diffSymbols({path: 'generated.json', oldSource, newSource})

  expect(diff.language).toBe('json')
  expect(diff.changes).toEqual([])
  expect(diff.skipped).toBe('too-large')
})

test('orders changes by bucket then by position in the new file', async () => {
  const oldSource =
    'export function stays() {\n  return 1\n}\nexport function goes() {\n  return 2\n}\n'
  const newSource =
    'export function stays() {\n  return 100\n}\nexport function arrives() {\n  return 3\n}\n'

  const diff = await diffSymbols({path: 'src/order.ts', oldSource, newSource})

  expect(diff.changes.map((change) => `${change.type}:${change.qualifiedName}`)).toEqual([
    'added:arrives',
    'modified:stays',
    'deleted:goes',
  ])
})

const TOTAL_FUNCTION = [
  'export function total(items, rate) {',
  '  const sum = items.reduce((subtotal, item) => subtotal + item.price, 0)',
  '  return sum * rate',
  '}',
  '',
].join('\n')

const PYTHON_TOTAL_FUNCTION = [
  'def total(items, rate):',
  '    value = sum(item.price for item in items)',
  '    return value * rate',
  '',
].join('\n')

interface FileSource {
  path: string
  source: string
}

interface DiffMoveParams {
  from: FileSource
  to: FileSource
}

// The engine reads one file at a time. So a symbol that moved to another file
// is a deleted change in one file and an added change in the other.
async function diffMove({from, to}: DiffMoveParams) {
  const before = await diffSymbols({path: from.path, oldSource: from.source, newSource: ''})
  const after = await diffSymbols({path: to.path, oldSource: '', newSource: to.source})
  return {deleted: before.changes, added: after.changes}
}

test.each([
  {
    move: 'the same TypeScript code',
    from: {path: 'src/cart.ts', source: TOTAL_FUNCTION},
    to: {path: 'src/price.ts', source: TOTAL_FUNCTION},
  },
  {
    move: 'the same Python code',
    from: {path: 'cart.py', source: PYTHON_TOTAL_FUNCTION},
    to: {path: 'price.py', source: PYTHON_TOTAL_FUNCTION},
  },
  {
    move: 'a new name',
    from: {path: 'src/cart.ts', source: TOTAL_FUNCTION},
    to: {path: 'src/price.ts', source: TOTAL_FUNCTION.replace('total', 'sumPrices')},
  },
  {
    move: 'other line breaks and indentation',
    from: {path: 'src/cart.ts', source: TOTAL_FUNCTION},
    to: {
      path: 'src/price.ts',
      source: [
        'export function total(items, rate) {',
        '    const sum = items.reduce(',
        '      (subtotal, item) => subtotal + item.price,',
        '      0',
        '    )',
        '    return sum * rate',
        '}',
        '',
      ].join('\n'),
    },
  },
  {
    move: 'other Python indentation',
    from: {path: 'cart.py', source: PYTHON_TOTAL_FUNCTION},
    to: {path: 'price.py', source: PYTHON_TOTAL_FUNCTION.replaceAll('    ', '  ')},
  },
  {
    move: 'no `export` keyword',
    from: {path: 'src/cart.ts', source: TOTAL_FUNCTION},
    to: {path: 'src/price.ts', source: TOTAL_FUNCTION.replace('export ', '')},
  },
])('keeps one body hash for a function moved to another file with $move', async ({from, to}) => {
  const {deleted, added} = await diffMove({from, to})

  expect(deleted).toMatchObject([
    {type: 'deleted', bodyHash: expect.stringMatching(/^[0-9a-f]{8}$/)},
  ])
  expect(added).toMatchObject([{type: 'added', bodyHash: deleted[0].bodyHash}])
})

test('gives another body hash to a function moved to another file with one new token', async () => {
  const {deleted, added} = await diffMove({
    from: {path: 'src/cart.ts', source: TOTAL_FUNCTION},
    to: {path: 'src/price.ts', source: TOTAL_FUNCTION.replace('item.price', 'item.cost')},
  })

  expect(added[0].bodyHash).toBeDefined()
  expect(added[0].bodyHash).not.toBe(deleted[0].bodyHash)
})

test('gives no body hash to a modified, a renamed or a moved change', async () => {
  const oldSource = [
    'export function edited() {\n  return 1\n}',
    `function sum(items, rate) {\n  ${CART_TOTAL}\n}`,
    `class Logger {\n  write(level, message) {\n    ${LOG_LINE}\n  }\n}`,
    'class Output {}',
  ].join('\n')
  const newSource = [
    'export function edited() {\n  return 2\n}',
    `function add(items, rate) {\n  ${CART_TOTAL}\n}`,
    'class Logger {}',
    `class Output {\n  write(level, message) {\n    ${LOG_LINE}\n  }\n}`,
  ].join('\n')

  const diff = await diffSymbols({path: 'src/cart.ts', oldSource, newSource})

  expect(diff.changes.map((change) => change.type)).toEqual(['modified', 'renamed', 'moved'])
  expect(diff.changes.filter((change) => Object.hasOwn(change, 'bodyHash'))).toEqual([])
})

test('gives no body hash to the row of an overload group that lost an overload', async () => {
  const oldSource = [
    'export function parse(input: string): Node',
    'export function parse(input: number): Node',
    'export function parse(input: string[]): Node[]',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')
  const newSource = [
    'export function parse(input: string): Node',
    'export function parse(input: string[]): Node[]',
    ...PARSE_IMPLEMENTATION,
  ].join('\n')

  const diff = await diffSymbols({path: 'src/parse.ts', oldSource, newSource})

  expect(diff.changes).toMatchObject([{type: 'modified', detail: {item: 'overload'}}])
  expect(diff.changes[0]).not.toHaveProperty('bodyHash')
})
