import type {Plugin} from '@oxlint/plugins'

import {noDynamicNamespaceImportAccess} from './rules/no-dynamic-namespace-import-access.ts'
import {noExportsInTest} from './rules/no-exports-in-test.ts'
import {noImplicitAnyLet} from './rules/no-implicit-any-let.ts'
import {noRedundantUseStrict} from './rules/no-redundant-use-strict.ts'
import {noStringCaseMismatch} from './rules/no-string-case-mismatch.ts'
import {noSuspiciousSemicolonInJsx} from './rules/no-suspicious-semicolon-in-jsx.ts'
import {noSvgWithoutTitle} from './rules/no-svg-without-title.ts'
import {noThisInStatic} from './rules/no-this-in-static.ts'
import {noUselessContinue} from './rules/no-useless-continue.ts'
import {noUselessStringRaw} from './rules/no-useless-string-raw.ts'
import {noVoidTypeReturn} from './rules/no-void-type-return.ts'
import {useGoogleFontDisplay} from './rules/use-google-font-display.ts'
import {useSimpleNumberKeys} from './rules/use-simple-number-keys.ts'
import {useVueMultiWordComponentNames} from './rules/use-vue-multi-word-component-names.ts'

/** The oxlint rules of this repository. A config names a rule as `@davidjfelix/<rule>`. */
const plugin = {
  meta: {name: '@davidjfelix/oxlint-plugin'},
  rules: {
    'no-dynamic-namespace-import-access': noDynamicNamespaceImportAccess,
    'no-exports-in-test': noExportsInTest,
    'no-implicit-any-let': noImplicitAnyLet,
    'no-redundant-use-strict': noRedundantUseStrict,
    'no-string-case-mismatch': noStringCaseMismatch,
    'no-suspicious-semicolon-in-jsx': noSuspiciousSemicolonInJsx,
    'no-svg-without-title': noSvgWithoutTitle,
    'no-this-in-static': noThisInStatic,
    'no-useless-continue': noUselessContinue,
    'no-useless-string-raw': noUselessStringRaw,
    'no-void-type-return': noVoidTypeReturn,
    'use-google-font-display': useGoogleFontDisplay,
    'use-simple-number-keys': useSimpleNumberKeys,
    'use-vue-multi-word-component-names': useVueMultiWordComponentNames,
  },
} satisfies Plugin

export default plugin
