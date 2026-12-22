import {testRule} from '../test-rule.ts'
import {noDynamicNamespaceImportAccess} from './no-dynamic-namespace-import-access.ts'

testRule({
  name: 'no-dynamic-namespace-import-access',
  rule: noDynamicNamespaceImportAccess,
  filename: 'file.ts',
  valid: [
    "import * as foo from 'foo'; foo.bar",
    "import * as foo from 'foo'; foo.bar[k]",
    "import * as foo from 'foo'; a[foo]",
    "import * as foo from 'foo'; type T = typeof foo['a']",
    "import * as foo from 'foo'; function f(foo) { foo[k] }",
    "import foo from 'foo'; foo[k]",
  ],
  invalid: [
    "import * as foo from 'foo'; foo['bar']",
    "import * as foo from 'foo'; foo[k]",
    "import * as foo from 'foo'; foo?.[k]",
    "import * as foo from 'foo'; function f() { return foo[k] }",
  ],
})
