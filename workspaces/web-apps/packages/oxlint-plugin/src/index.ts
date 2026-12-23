import type {Plugin} from '@oxlint/plugins'

import {consistentTypeExports} from './rules/consistent-type-exports.ts'
import {dotNotation} from './rules/dot-notation.ts'
import {noAssignInExpressions} from './rules/no-assign-in-expressions.ts'
import {noDynamicNamespaceImportAccess} from './rules/no-dynamic-namespace-import-access.ts'
import {noExportsInTest} from './rules/no-exports-in-test.ts'
import {noFunctionExpression} from './rules/no-function-expression.ts'
import {noImplicitAnyLet} from './rules/no-implicit-any-let.ts'
import {noOctalEscape} from './rules/no-octal-escape.ts'
import {noRedundantUseStrict} from './rules/no-redundant-use-strict.ts'
import {noStringCaseMismatch} from './rules/no-string-case-mismatch.ts'
import {noSuspiciousSemicolonInJsx} from './rules/no-suspicious-semicolon-in-jsx.ts'
import {noSvgWithoutTitle} from './rules/no-svg-without-title.ts'
import {noThisInStatic} from './rules/no-this-in-static.ts'
import {noUnusedTemplateLiteral} from './rules/no-unused-template-literal.ts'
import {noUselessComputedKey} from './rules/no-useless-computed-key.ts'
import {noUselessContinue} from './rules/no-useless-continue.ts'
import {noUselessElse} from './rules/no-useless-else.ts'
import {noUselessStringRaw} from './rules/no-useless-string-raw.ts'
import {noVoidTypeReturn} from './rules/no-void-type-return.ts'
import {preferOptionalChain} from './rules/prefer-optional-chain.ts'
import {useGoogleFontDisplay} from './rules/use-google-font-display.ts'
import {useSimpleNumberKeys} from './rules/use-simple-number-keys.ts'
import {useVueMultiWordComponentNames} from './rules/use-vue-multi-word-component-names.ts'

/** The oxlint rules of this repository. A config names a rule as `@davidjfelix/<rule>`. */
const plugin = {
  meta: {name: '@davidjfelix/oxlint-plugin'},
  rules: {
    'consistent-type-exports': consistentTypeExports,
    'dot-notation': dotNotation,
    'no-assign-in-expressions': noAssignInExpressions,
    'no-dynamic-namespace-import-access': noDynamicNamespaceImportAccess,
    'no-exports-in-test': noExportsInTest,
    'no-function-expression': noFunctionExpression,
    'no-implicit-any-let': noImplicitAnyLet,
    'no-octal-escape': noOctalEscape,
    'no-redundant-use-strict': noRedundantUseStrict,
    'no-string-case-mismatch': noStringCaseMismatch,
    'no-suspicious-semicolon-in-jsx': noSuspiciousSemicolonInJsx,
    'no-svg-without-title': noSvgWithoutTitle,
    'no-this-in-static': noThisInStatic,
    'no-unused-template-literal': noUnusedTemplateLiteral,
    'no-useless-computed-key': noUselessComputedKey,
    'no-useless-continue': noUselessContinue,
    'no-useless-else': noUselessElse,
    'no-useless-string-raw': noUselessStringRaw,
    'no-void-type-return': noVoidTypeReturn,
    'prefer-optional-chain': preferOptionalChain,
    'use-google-font-display': useGoogleFontDisplay,
    'use-simple-number-keys': useSimpleNumberKeys,
    'use-vue-multi-word-component-names': useVueMultiWordComponentNames,
  },
} satisfies Plugin

export default plugin
