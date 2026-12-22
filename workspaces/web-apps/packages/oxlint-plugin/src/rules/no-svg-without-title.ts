import type {ESTree, Rule} from '@oxlint/plugins'

import {getAttribute, getStaticValue, isNamed} from '../jsx-elements.ts'

function hasTitle({children}: ESTree.JSXElement) {
  return children.some(
    (child) =>
      child.type === 'JSXElement' &&
      isNamed({element: child.openingElement, name: 'title'}) &&
      child.children.some((content) => content.type !== 'JSXText' || content.value.trim() !== ''),
  )
}

function hasLabel(element: ESTree.JSXOpeningElement) {
  const label = getAttribute({element, name: 'aria-label'})
  const value = getStaticValue(label)
  return label !== undefined && typeof value !== 'boolean' && value?.trim() !== ''
}

function isHidden(element: ESTree.JSXOpeningElement) {
  const ariaHidden = getStaticValue(getAttribute({element, name: 'aria-hidden'}))
  const role = getStaticValue(getAttribute({element, name: 'role'}))
  return ariaHidden === true || ariaHidden === 'true' || role === 'none' || role === 'presentation'
}

export const noSvgWithoutTitle = {
  meta: {
    type: 'problem',
    docs: {description: 'Require a text alternative for each `svg` element in JSX.'},
  },
  create(context) {
    const ids = new Set<string>()
    const labelledSvgs: {node: ESTree.JSXOpeningElement; labelIds: string[]}[] = []

    function report(node: ESTree.JSXOpeningElement) {
      context.report({
        node,
        message:
          'A screen reader cannot name this image. Add a `title` child or an `aria-label`, or set `aria-hidden` if the image is decoration.',
      })
    }

    return {
      JSXAttribute(node) {
        const id = getStaticValue(node)
        if (node.name.name === 'id' && typeof id === 'string') {
          ids.add(id)
        }
      },
      JSXElement(node) {
        const element = node.openingElement
        if (
          !isNamed({element, name: 'svg'}) ||
          isHidden(element) ||
          hasTitle(node) ||
          hasLabel(element)
        ) {
          return
        }
        const labelledBy = getAttribute({element, name: 'aria-labelledby'})
        const labelIds = getStaticValue(labelledBy)
        if (typeof labelIds === 'string') {
          labelledSvgs.push({node: element, labelIds: labelIds.split(/\s+/u)})
        } else if (labelledBy === undefined) {
          report(element)
        }
      },
      'Program:exit'() {
        for (const {node, labelIds} of labelledSvgs) {
          if (!labelIds.some((id) => ids.has(id))) {
            report(node)
          }
        }
      },
    }
  },
} satisfies Rule
