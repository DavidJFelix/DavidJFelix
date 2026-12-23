import type {ESTree} from '@oxlint/plugins'

import {getStaticString} from './get-static-string.ts'

interface ElementNameParams {
  element: ESTree.JSXOpeningElement
  name: string
}

export function isNamed({element, name}: ElementNameParams) {
  return element.name.type === 'JSXIdentifier' && element.name.name === name
}

export function getAttribute({element, name}: ElementNameParams) {
  return element.attributes.find(
    (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === name,
  )
}

export function getStaticValue(
  attribute: ESTree.JSXAttributeItem | undefined,
): string | boolean | undefined {
  if (attribute?.type !== 'JSXAttribute') {
    return undefined
  }
  if (attribute.value === null) {
    return true
  }
  const value =
    attribute.value.type === 'JSXExpressionContainer' ? attribute.value.expression : attribute.value
  return value.type === 'Literal' && typeof value.value === 'boolean'
    ? value.value
    : getStaticString(value)
}
