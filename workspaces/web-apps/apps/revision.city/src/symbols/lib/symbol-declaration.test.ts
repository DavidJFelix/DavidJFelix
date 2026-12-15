import {expect, test} from 'vitest'

import type {CodeSymbol} from './code-symbol'
import {diffSymbols} from './diff-symbols'
import {extractSymbols} from './extract-symbols'
import {LANGUAGES} from './language-registry'
import {MAX_DECLARATION_CHARACTERS} from './symbol-declaration'

interface ExtractParams {
  languageId: string
  source: string
}

async function extract({languageId, source}: ExtractParams): Promise<readonly CodeSymbol[]> {
  const language = LANGUAGES.find((entry) => entry.id === languageId)
  if (language === undefined) {
    throw new Error(`No language registered for ${languageId}`)
  }
  const extraction = extractSymbols({source, parser: await language.loadParser()})
  if (extraction.tooLarge) {
    throw new Error('The source is too large to extract.')
  }
  return extraction.symbols
}

async function declarationsIn(params: ExtractParams): Promise<Record<string, string | undefined>> {
  const symbols = await extract(params)
  return Object.fromEntries(symbols.map((symbol) => [symbol.qualifiedName, symbol.declaration]))
}

test.each([
  {
    languageId: 'typescript',
    source: `export function greet(name: string, greeting = 'Hello'): string {
  return greeting + name
}

export class Widget<T> extends Base implements Shape {
  constructor(private readonly size: number) {
    super()
  }

  async render(target: Element): Promise<void> {}
}

export const double = (value: number): number => {
  return value * 2
}
`,
    expected: {
      greet: "function greet(name: string, greeting = 'Hello'): string",
      Widget: 'class Widget<T> extends Base implements Shape',
      'Widget.constructor': 'constructor(private readonly size: number)',
      'Widget.render': 'async render(target: Element): Promise<void>',
      double: 'const double = (value: number): number =>',
    },
  },
  {
    languageId: 'python',
    source: 'def total(items: list[int], start: int = 0) -> int:\n    return sum(items, start)\n',
    expected: {total: 'def total(items: list[int], start: int = 0) -> int'},
  },
  {
    languageId: 'go',
    source: 'package stack\n\nfunc (s *Stack) Push(value int) error {\n\treturn nil\n}\n',
    expected: {'Stack.Push': 'func (s *Stack) Push(value int) error'},
  },
  {
    languageId: 'rust',
    source: 'pub fn parse(input: &str) -> Result<Ast, Error> {\n    todo!()\n}\n',
    expected: {parse: 'pub fn parse(input: &str) -> Result<Ast, Error>'},
  },
  {
    languageId: 'java',
    source: `public class Calculator {
  public static int add(int a, int b) throws ArithmeticException {
    return a + b;
  }
}
`,
    expected: {
      Calculator: 'public class Calculator',
      'Calculator.add': 'public static int add(int a, int b) throws ArithmeticException',
    },
  },
])('reads the declarations of $languageId symbols', async ({languageId, source, expected}) => {
  expect(await declarationsIn({languageId, source})).toEqual(expected)
})

test('gives no declaration to a symbol without a body', async () => {
  const source = `export const LIMIT = 10
export const triple = (value: number) => value * 3
abstract class Shape {
  abstract area(): number
}
test('adds', () => {})
`

  expect(await declarationsIn({languageId: 'typescript', source})).toEqual({
    LIMIT: undefined,
    triple: undefined,
    Shape: 'abstract class Shape',
    'Shape.area': undefined,
    "test('adds')": undefined,
  })
  const [limit] = await extract({languageId: 'typescript', source})
  expect(limit).not.toHaveProperty('declaration')
})

test('puts the decorators of a symbol in its declaration', async () => {
  const typescript = `class Button {
  @HostListener('click')
  onClick(event: Event) {}
}
`
  const python = '@lru_cache(maxsize=8)\ndef fib(n: int) -> int:\n    return n\n'

  expect(await declarationsIn({languageId: 'typescript', source: typescript})).toMatchObject({
    'Button.onClick': "@HostListener('click') onClick(event: Event)",
  })
  expect(await declarationsIn({languageId: 'python', source: python})).toEqual({
    fib: '@lru_cache(maxsize=8) def fib(n: int) -> int',
  })
})

test('does not end the declaration at a block in a default value', async () => {
  const source = 'function retry(onError = () => {}, attempts = 3) {}\n'

  expect(await declarationsIn({languageId: 'typescript', source})).toEqual({
    retry: 'function retry(onError = () => {}, attempts = 3)',
  })
})

test('gives no declaration over the length limit, not a cut one', async () => {
  const atLimit = 'a'.repeat(MAX_DECLARATION_CHARACTERS - 'function f()'.length)
  const source = `function f(${atLimit}) {}\nfunction g(${atLimit}b) {}\n`

  const declarations = await declarationsIn({languageId: 'typescript', source})

  expect(declarations.f).toHaveLength(MAX_DECLARATION_CHARACTERS)
  expect(declarations.g).toBeUndefined()
})

test('measures the length limit after white space is collapsed', async () => {
  const source = `function f(\n${' '.repeat(MAX_DECLARATION_CHARACTERS)}value: number\n) {}\n`

  expect(await declarationsIn({languageId: 'typescript', source})).toEqual({
    f: 'function f(value: number)',
  })
})

test('gives equal declarations to a change of only the body', async () => {
  const diff = await diffSymbols({
    path: 'src/greet.ts',
    oldSource: 'export function greet(name: string): string {\n  return name\n}\n',
    newSource: "export function greet(name: string): string {\n  return 'hi ' + name\n}\n",
  })

  expect(diff.changes).toEqual([
    expect.objectContaining({
      type: 'modified',
      oldDeclaration: 'function greet(name: string): string',
      newDeclaration: 'function greet(name: string): string',
    }),
  ])
})

test.each([
  {
    edit: 'a new parameter',
    path: 'src/greet.ts',
    oldSource: 'function greet(name: string) {\n  return name\n}\n',
    newSource: 'function greet(name: string, loud: boolean) {\n  return name\n}\n',
    oldDeclaration: 'function greet(name: string)',
    newDeclaration: 'function greet(name: string, loud: boolean)',
  },
  {
    edit: 'a new return type',
    path: 'src/greet.ts',
    oldSource: 'function greet(name: string) {\n  return name\n}\n',
    newSource: 'function greet(name: string): string {\n  return name\n}\n',
    oldDeclaration: 'function greet(name: string)',
    newDeclaration: 'function greet(name: string): string',
  },
  {
    edit: 'a new decorator',
    path: 'greet.py',
    oldSource: 'def greet(name):\n    return name\n',
    newSource: '@cache\ndef greet(name):\n    return name\n',
    oldDeclaration: 'def greet(name)',
    newDeclaration: '@cache def greet(name)',
  },
])(
  'gives different declarations for $edit',
  async ({path, oldSource, newSource, oldDeclaration, newDeclaration}) => {
    const diff = await diffSymbols({path, oldSource, newSource})

    expect(diff.changes).toEqual([
      expect.objectContaining({type: 'modified', oldDeclaration, newDeclaration}),
    ])
  },
)

test('gives equal declarations when only the white space of the declaration changed', async () => {
  const diff = await diffSymbols({
    path: 'Greeter.java',
    oldSource:
      'class Greeter {\n  String greet(String name, int times) {\n    return name;\n  }\n}\n',
    newSource:
      'class Greeter {\n  String greet(\n      String name,\n      int    times\n  )\n  {\n    return name + times;\n  }\n}\n',
  })

  expect(diff.changes).toEqual([
    expect.objectContaining({
      qualifiedName: 'Greeter.greet',
      oldDeclaration: 'String greet(String name, int times)',
      newDeclaration: 'String greet(String name, int times)',
    }),
  ])
})

test('gives the declaration of the one side that an added or a deleted symbol has', async () => {
  const diff = await diffSymbols({
    path: 'src/greet.ts',
    oldSource: 'function farewell() {}\n',
    newSource: 'function welcome(name: string) {}\n',
  })

  expect(diff.changes).toEqual([
    expect.objectContaining({type: 'added', newDeclaration: 'function welcome(name: string)'}),
    expect.objectContaining({type: 'deleted', oldDeclaration: 'function farewell()'}),
  ])
  expect(diff.changes[0]).not.toHaveProperty('oldDeclaration')
  expect(diff.changes[1]).not.toHaveProperty('newDeclaration')
})

test('gives both declarations to a renamed symbol', async () => {
  const body = '{\n  return items.reduce((subtotal, item) => subtotal + item.price, 0)\n}\n'

  const diff = await diffSymbols({
    path: 'src/cart.ts',
    oldSource: `function sum(items: Item[]) ${body}`,
    newSource: `function total(items: Item[]) ${body}`,
  })

  expect(diff.changes).toEqual([
    expect.objectContaining({
      type: 'renamed',
      oldDeclaration: 'function sum(items: Item[])',
      newDeclaration: 'function total(items: Item[])',
    }),
  ])
})
