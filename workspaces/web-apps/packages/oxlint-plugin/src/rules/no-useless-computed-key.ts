import type {ESTree, Rule} from '@oxlint/plugins'

import {getStaticString} from '../get-static-string.ts'

type ClassMember = ESTree.AccessorProperty | ESTree.MethodDefinition | ESTree.PropertyDefinition
type TypeMember = ClassMember | ESTree.TSMethodSignature | ESTree.TSPropertySignature
type ValueMember =
  | ClassMember
  | ESTree.AssignmentTargetProperty
  | ESTree.BindingProperty
  | ESTree.ObjectMethodProperty
  | ESTree.ObjectProperty

const SPECIAL_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export const noUselessComputedKey = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow a computed key with a fixed value in a type, an enum, or an abstract member, or as a template literal.',
    },
  },
  create(context) {
    function report(key: ESTree.Node) {
      context.report({node: key, message: 'The key has a fixed value. Remove the brackets.'})
    }

    function checkTypeMember({computed, key}: TypeMember) {
      if (computed && (key.type === 'Literal' || getStaticString(key) !== undefined)) {
        report(key)
      }
    }

    function checkAbstractMember(member: ClassMember) {
      if (!SPECIAL_KEYS.has(getStaticString(member.key) ?? '')) {
        checkTypeMember(member)
      }
    }

    // The built-in `no-useless-computed-key` reports the other literals.
    function checkTemplateKey({computed, key}: ValueMember) {
      const name = key.type === 'TemplateLiteral' ? getStaticString(key) : undefined
      if (computed && name !== undefined && !SPECIAL_KEYS.has(name)) {
        report(key)
      }
    }

    return {
      TSPropertySignature: checkTypeMember,
      TSMethodSignature: checkTypeMember,
      TSAbstractPropertyDefinition: checkAbstractMember,
      TSAbstractMethodDefinition: checkAbstractMember,
      TSAbstractAccessorProperty: checkAbstractMember,
      TSEnumMember({computed, id}) {
        if (computed) {
          report(id)
        }
      },
      Property: checkTemplateKey,
      PropertyDefinition: checkTemplateKey,
      MethodDefinition: checkTemplateKey,
      AccessorProperty: checkTemplateKey,
    }
  },
} satisfies Rule
