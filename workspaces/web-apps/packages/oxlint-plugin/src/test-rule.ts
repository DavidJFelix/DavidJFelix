import type {Rule} from '@oxlint/plugins'
import {RuleTester} from 'oxlint/plugins-dev'
import {test} from 'vitest'

// Runs the callback at once, so the cases are top-level tests and not a `describe` block.
RuleTester.describe = (_name, registerCases) => registerCases()
RuleTester.it = test

type RuleCase = string | {code: string; filename: string}

interface TestRuleParams {
  name: string
  rule: Rule
  filename: string
  valid: RuleCase[]
  invalid: RuleCase[]
}

export function testRule({name, rule, filename, valid, invalid}: TestRuleParams) {
  const toCase = (ruleCase: RuleCase) =>
    typeof ruleCase === 'string' ? {code: ruleCase, filename} : ruleCase

  new RuleTester().run(name, rule, {
    valid: valid.map(toCase),
    invalid: invalid.map((ruleCase) => ({...toCase(ruleCase), errors: 1})),
  })
}
