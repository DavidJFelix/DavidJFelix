import {basename} from 'node:path'

import type {ESTree, Rule} from '@oxlint/plugins'

import {getStaticString} from '../get-static-string.ts'

const COMPONENT_FUNCTIONS = ['createApp', 'defineComponent', 'defineOptions']
const VUE_COMPONENT_NAMES = [
  'App',
  'Component',
  'KeepAlive',
  'Suspense',
  'Teleport',
  'Transition',
  'TransitionGroup',
]
const ALLOWED_NAMES = new Set(VUE_COMPONENT_NAMES.map((name) => name.toLowerCase()))
const TWO_WORDS = /.-.|[\p{Ll}\d]\p{Lu}|\p{Lu}\p{Lu}\p{Ll}/u

function isAllowed(name: string) {
  return TWO_WORDS.test(name) || ALLOWED_NAMES.has(name.toLowerCase())
}

function getImportedName(specifier: ESTree.ImportDeclarationSpecifier) {
  return specifier.type === 'ImportSpecifier' && specifier.imported.type === 'Identifier'
    ? specifier.imported.name
    : ''
}

function findNameValue(options: ESTree.ObjectExpression) {
  for (const property of options.properties) {
    if (property.type === 'Property' && !property.computed) {
      const {key, value} = property
      if ((key.type === 'Identifier' ? key.name : getStaticString(key)) === 'name') {
        return value
      }
    }
  }
  return undefined
}

export const useVueMultiWordComponentNames = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Require two or more words in the name of a Vue component.'},
  },
  create(context) {
    const isVueFile = context.filename.endsWith('.vue')
    // Nuxt imports the Vue functions by itself in a `.vue` file.
    const componentFunctions = new Set(isVueFile ? COMPONENT_FUNCTIONS : [])
    let hasNameOption = false

    function check({node, name}: {node: ESTree.Node; name: string}) {
      if (!isAllowed(name)) {
        context.report({
          node,
          message: `An HTML element can get the name \`${name}\`. Use two or more words for this component.`,
        })
      }
    }

    function checkOptions(options: ESTree.Node | undefined) {
      const value = options?.type === 'ObjectExpression' ? findNameValue(options) : undefined
      if (value) {
        hasNameOption = true
        const name = getStaticString(value)
        if (name !== undefined) {
          check({node: value, name})
        }
      }
    }

    return {
      ImportDeclaration({source, specifiers}) {
        for (const specifier of specifiers) {
          if (source.value === 'vue' && COMPONENT_FUNCTIONS.includes(getImportedName(specifier))) {
            componentFunctions.add(specifier.local.name)
          } else {
            componentFunctions.delete(specifier.local.name)
          }
        }
      },
      CallExpression({callee, arguments: [options]}) {
        if (callee.type === 'Identifier' && componentFunctions.has(callee.name)) {
          checkOptions(options)
        }
      },
      ExportDefaultDeclaration({declaration}) {
        if (isVueFile) {
          checkOptions(declaration)
        }
      },
      'Program:exit'(node) {
        if (isVueFile && !hasNameOption) {
          check({node, name: basename(context.filename, '.vue')})
        }
      },
    }
  },
} satisfies Rule
