import {GFM, parser} from '@lezer/markdown'
import {array, assert, constantFrom, property} from 'fast-check'
import {expect, test} from 'vitest'
import type {Finding, FindingProof} from './findings'
import {
  fingerprintFinding,
  formatCheckRunOutput,
  formatFindingComment,
  formatReviewBody,
  neutralizeMarkdown,
  readFindingHead,
  readFingerprint,
} from './review-markdown'
import type {PullRequestReview} from './review-pull-request'

const ZERO_WIDTH_SPACE = '\u200B'

const finding: Finding = {
  reviewerId: 'security',
  path: 'src/a.ts',
  severity: 'high',
  title: 'Token leaks',
  body: 'The token reaches the log.',
  checked: true,
  startLine: 4,
  endLine: 4,
}

const FINGERPRINT = '0123456789abcdef'
const HEAD_SHA = 'abc123'
const HEAD_FILES_URL = `https://github.com/acme/repo/blob/${HEAD_SHA}`

const formatComment = (changes: Partial<Finding> = {}) =>
  formatFindingComment({
    finding: {...finding, ...changes},
    fingerprint: FINGERPRINT,
    repository: {owner: 'acme', name: 'repo'},
    headSha: HEAD_SHA,
  })

test.each([
  {text: 'ask @someone', expected: `ask @${ZERO_WIDTH_SPACE}someone`},
  {text: 'ping @org/team', expected: `ping @${ZERO_WIDTH_SPACE}org/team`},
  {
    text: 'see #12 and owner/repo#3',
    expected: `see #${ZERO_WIDTH_SPACE}12 and owner/repo#${ZERO_WIDTH_SPACE}3`,
  },
  {text: 'see GH-12', expected: `see GH-${ZERO_WIDTH_SPACE}12`},
  {
    text: '<img src=x> </b> <!-- x -->',
    expected: `<${ZERO_WIDTH_SPACE}img src=x> <${ZERO_WIDTH_SPACE}/b> <${ZERO_WIDTH_SPACE}!-- x -->`,
  },
  {text: 'in `@Override` code', expected: `in \`@${ZERO_WIDTH_SPACE}Override\` code`},
  {
    text: 'see gh-12, GH\\-12, &#64;someone, and &commat;x',
    expected: `see gh-${ZERO_WIDTH_SPACE}12, GH\\-${ZERO_WIDTH_SPACE}12, &${ZERO_WIDTH_SPACE}#${ZERO_WIDTH_SPACE}64;someone, and &${ZERO_WIDTH_SPACE}commat;x`,
  },
  {
    text: 'see https://github.com/o/r/issues/1 and [x](//www.GitHub\\.com\\/o/r/pull/2)',
    expected: `see https://redirect.github.com/o/r/issues/1 and [x]${ZERO_WIDTH_SPACE}(//redirect.github.com\\/o/r/pull/2)`,
  },
  {
    text: 'see [the fix](https://example.com/a) and ![x](https://example.com/a.png)',
    expected: `see [the fix]${ZERO_WIDTH_SPACE}(https://example.com/a) and ![x]${ZERO_WIDTH_SPACE}(https://example.com/a.png)`,
  },
  {
    text: 'see [a][r], [r][], and [r]\n\n[r]: https://example.com/a\n> [q]: https://example.com/b',
    expected: `see [a][r], [r][], and [r]\n\n[r]${ZERO_WIDTH_SPACE}: https://example.com/a\n> [q]${ZERO_WIDTH_SPACE}: https://example.com/b`,
  },
  {
    text: '[the\nfix](https://example.com/a) [![b](https://example.com/b.svg)](https://example.com/c)',
    expected: `[the\nfix]${ZERO_WIDTH_SPACE}(https://example.com/a) [![b]${ZERO_WIDTH_SPACE}(https://example.com/b.svg)]${ZERO_WIDTH_SPACE}(https://example.com/c)`,
  },
  {
    text: 'see [^1]\n\n[^1]: [x](https://example.com/a)',
    expected: `see [^1]\n\n[^1]${ZERO_WIDTH_SPACE}: [x]${ZERO_WIDTH_SPACE}(https://example.com/a)`,
  },
  {text: 'see https://example.com/a [x] (y)', expected: 'see https://example.com/a [x] (y)'},
  {
    text: 'api.github.com/repos, my_github.com/o, my-github.com/o, github.com',
    expected: 'api.github.com/repos, my_github.com/o, my-github.com/o, github.com',
  },
  {text: '_www.github.com/o/r/issues/1', expected: '_redirect.github.com/o/r/issues/1'},
  {
    text: 'Fix:\n\n```suggestion\nevil()\n```\n\n> ~~~ Suggestion',
    expected: `Fix:\n\n\`\`\`${ZERO_WIDTH_SPACE}suggestion\nevil()\n\`\`\`\n\n> ~~~ ${ZERO_WIDTH_SPACE}Suggestion`,
  },
  {text: 'a < b & c; @ alone, # heading', expected: 'a < b & c; @ alone, # heading'},
])(
  'neutralizeMarkdown stops mentions, references, suggestions, links, and HTML in $text',
  ({text, expected}) => {
    expect(neutralizeMarkdown(text)).toBe(expected)
    expect(neutralizeMarkdown(expected)).toBe(expected)
  },
)

test('formatFindingComment starts with the fingerprint and puts the text after it', () => {
  const comment = formatComment({title: 'Leak\r\nfor\r@someone', body: 'Ask @someone.'})

  expect(comment).toBe(
    [
      '<!-- revision-city:0123456789abcdef -->',
      `**high** (security): Leak for @${ZERO_WIDTH_SPACE}someone`,
      `Ask @${ZERO_WIDTH_SPACE}someone.`,
    ].join('\n\n'),
  )
  expect(readFingerprint(comment)).toBe('0123456789abcdef')
})

test('formatFindingComment fences a suggestion so that its backticks cannot close the fence', () => {
  const comment = formatComment({suggestion: 'const fence = "````"\n'})

  expect(comment).toContain('\n\n`````suggestion\nconst fence = "````"\n`````\n\n')
})

test('formatFindingComment keeps an empty suggestion, which deletes the lines', () => {
  const comment = formatComment({suggestion: ''})

  expect(comment).toContain('\n\n```suggestion\n```\n\n')
})

test('formatFindingComment puts the body after the suggestion, so that a fence it leaves open cannot take in the suggestion', () => {
  const comment = formatComment({body: '```ts\nopen', suggestion: 'fixed()'})

  expect(comment).toBe(
    [
      '<!-- revision-city:0123456789abcdef -->',
      '**high** (security): Token leaks',
      '```suggestion\nfixed()\n```',
      '```ts\nopen',
    ].join('\n\n'),
  )
})

const HEAD = ['<!-- revision-city:0123456789abcdef -->', '**high** (security): Token leaks']
const PROOF_OPEN = '<details>\n<summary>Proof</summary>'
const PROOF_CLOSE = '</details>'

const proof: FindingProof = {
  quotes: [
    {
      claim: 'The comment says that a new attempt pays again.',
      quote: 'A new attempt pays again\nfor a result that nobody posts.',
      file: {path: 'src/a.ts', lines: {first: 61, last: 62}},
    },
    {claim: 'The step returns at once.', quote: 'return early()', unresolvedPath: 'lib/b.ts'},
  ],
  conclusion: 'So the comment contradicts the code.',
}

test('formatFindingComment folds the proof into a section after the body', () => {
  const comment = formatComment({suggestion: 'fixed()', proof})

  expect(comment).toBe(
    [
      ...HEAD,
      '```suggestion\nfixed()\n```',
      'The token reaches the log.',
      PROOF_OPEN,
      [
        '- **The comment says that a new attempt pays again.**',
        `  - File: [\`src/a.ts\` L61-L62](${HEAD_FILES_URL}/src/a.ts?plain=1#L61-L62)`,
        '  - Quote:',
        '    ```typescript',
        '    A new attempt pays again',
        '    for a result that nobody posts.',
        '    ```',
        '- **The step returns at once.**',
        '  - File: `lib/b.ts`',
        '  - Quote:',
        '    ```typescript',
        '    return early()',
        '    ```',
      ].join('\n'),
      'So the comment contradicts the code.',
      PROOF_CLOSE,
    ].join('\n\n'),
  )
  expect(readFingerprint(comment)).toBe(FINGERPRINT)
  expect(readFindingHead(comment)).toEqual({severity: 'high', reviewerId: 'security'})
})

test('formatFindingComment shows a proof without quotes as its text only', () => {
  const comment = formatComment({
    proof: {quotes: [], conclusion: ' a.ts line 2 drops the value.\n'},
  })

  expect(comment).toBe(
    [
      ...HEAD,
      'The token reaches the log.',
      PROOF_OPEN,
      'a.ts line 2 drops the value.',
      PROOF_CLOSE,
    ].join('\n\n'),
  )
})

test.each([
  {
    name: 'one line',
    lines: {first: 61, last: 61},
    link: `L61](${HEAD_FILES_URL}/src/a.ts?plain=1#L61)`,
  },
  {
    name: 'a line range',
    lines: {first: 61, last: 62},
    link: `L61-L62](${HEAD_FILES_URL}/src/a.ts?plain=1#L61-L62)`,
  },
  {name: 'no line numbers', lines: undefined, link: `](${HEAD_FILES_URL}/src/a.ts)`},
])('formatFindingComment links a quoted file with $name', ({lines, link}) => {
  const comment = formatComment({
    proof: {quotes: [{claim: 'It drops the value.', file: {path: 'src/a.ts', lines}}]},
  })

  expect(comment).toContain(
    `\n\n- **It drops the value.**\n  - File: [\`src/a.ts\`${lines === undefined ? '' : ' '}${link}\n\n${PROOF_CLOSE}`,
  )
})

test('formatFindingComment gives a quote without a usable claim a fixed label', () => {
  const comment = formatComment({
    proof: {quotes: [{quote: 'drop(value)'}, {claim: '...', unresolvedPath: 'b.ts'}]},
  })

  expect(comment).toContain(
    [
      PROOF_OPEN,
      '- **Quoted lines**\n  - Quote:\n    ```\n    drop(value)\n    ```\n- **Quoted lines**\n  - File: `b.ts`',
      PROOF_CLOSE,
    ].join('\n\n'),
  )
})

test('formatFindingComment neutralizes each model text of the proof outside a code block, but not its own markup', () => {
  const comment = formatComment({
    proof: {
      quotes: [
        {
          claim: ' Ask @someone\r\nnow </details> ',
          quote: '<img src=x> for @someone',
          unresolvedPath: 'lib/@scope\n/b.ts',
        },
        {claim: 'See [x](https://example.com/a).', file: {path: 'src/@scope/a.ts'}},
      ],
      conclusion: 'See #12 and </details>.',
    },
  })

  expect(comment).toBe(
    [
      ...HEAD,
      'The token reaches the log.',
      PROOF_OPEN,
      [
        `- **Ask @${ZERO_WIDTH_SPACE}someone now <${ZERO_WIDTH_SPACE}/details>**`,
        `  - File: \`lib/@${ZERO_WIDTH_SPACE}scope /b.ts\``,
        '  - Quote:',
        '    ```typescript',
        '    <img src=x> for @someone',
        '    ```',
        `- **See [x]${ZERO_WIDTH_SPACE}(https://example.com/a).**`,
        `  - File: [\`src/@${ZERO_WIDTH_SPACE}scope/a.ts\`](${HEAD_FILES_URL}/src/%40scope/a.ts)`,
      ].join('\n'),
      `See #${ZERO_WIDTH_SPACE}12 and <${ZERO_WIDTH_SPACE}/details>.`,
      PROOF_CLOSE,
    ].join('\n\n'),
  )
})

test('formatFindingComment fences and indents a quote so that it cannot close its code block', () => {
  const comment = formatComment({
    proof: {
      quotes: [
        {
          claim: 'It has fences.',
          quote: 'first\r```\rsecond\r\n\n````ts\nlast\n',
          unresolvedPath: 'notes.md',
        },
      ],
    },
  })

  expect(comment).toContain(
    [
      '  - Quote:',
      '    `````markdown',
      '    first',
      '    ```',
      '    second',
      '    ',
      '    ````ts',
      '    last',
      '    `````',
      '',
      PROOF_CLOSE,
    ].join('\n'),
  )
})

const HALF_SURROGATE_PAIR = String.fromCodePoint(0xd800)

test.each([
  {
    name: 'Markdown and address characters',
    path: 'src/a (b)#c?d%e`f]g\nh [i]/j.ts',
    shown: '``src/a (b)#c?d%e`f]g h [i]/j.ts``',
    address: 'src/a%20%28b%29%23c%3Fd%25e%60f%5Dg%0Ah%20%5Bi%5D/j.ts',
  },
  {
    name: 'half of a surrogate pair',
    path: `a${HALF_SURROGATE_PAIR}.ts`,
    shown: `\`a${HALF_SURROGATE_PAIR}.ts\``,
    address: 'a%EF%BF%BD.ts',
  },
])(
  'formatFindingComment encodes a path with $name, so that it cannot change the link',
  ({path, shown, address}) => {
    const comment = formatComment({
      proof: {quotes: [{claim: 'It drops the value.', file: {path, lines: {first: 2, last: 2}}}]},
    })

    expect(comment).toContain(
      `\n  - File: [${shown} L2](${HEAD_FILES_URL}/${address}?plain=1#L2)\n\n${PROOF_CLOSE}`,
    )
  },
)

const BACKTICK_CLOSER = '<!--\n`````\n<!-- -->'
const TILDE_CLOSER = '<!--\n~~~~\n<!-- -->'

test.each([
  {name: 'has no fence', body: 'Plain ``code`` and ~~old~~ text.', closers: []},
  {name: 'closes its code block', body: '````ts\ncode\n````', closers: [BACKTICK_CLOSER]},
  {name: 'leaves a code block open', body: '````ts\nopen', closers: [BACKTICK_CLOSER]},
  {name: 'leaves a code block with tildes open', body: '~~~\nopen', closers: [TILDE_CLOSER]},
  {
    name: 'has fences of both kinds',
    body: '~~~\n````\nopen',
    closers: [BACKTICK_CLOSER, TILDE_CLOSER],
  },
])(
  'formatFindingComment puts a hidden closing fence before the proof when the body $name',
  ({body, closers}) => {
    const comment = formatComment({body, proof: {quotes: [], conclusion: 'It drops the value.'}})

    expect(comment).toBe(
      [...HEAD, body, ...closers, PROOF_OPEN, 'It drops the value.', PROOF_CLOSE].join('\n\n'),
    )
  },
)

test('formatFindingComment puts a hidden closing fence after a conclusion that leaves a code block open', () => {
  const comment = formatComment({proof: {quotes: [], conclusion: '````ts\nopen'}})

  expect(comment).toBe(
    [
      ...HEAD,
      'The token reaches the log.',
      PROOF_OPEN,
      '````ts\nopen',
      BACKTICK_CLOSER,
      PROOF_CLOSE,
    ].join('\n\n'),
  )
})

const gfmParser = parser.configure(GFM)

function blocksAround(markdown: string, text: string): string[] {
  const blocks: string[] = []
  let node = gfmParser.parse(markdown).resolveInner(markdown.lastIndexOf(text), 1)
  while (node.parent !== null) {
    blocks.push(node.name)
    node = node.parent
  }
  return blocks
}

const HOSTILE_PARTS = [
  '```',
  '````',
  '~~~',
  '~~~~',
  '`',
  '- ',
  '1. ',
  '> ',
  '  ',
  '    ',
  '\t',
  '\n',
  '\n\n',
  '\r',
  'text',
  '<!--',
  '-->',
  '</details>',
  '|a|b|',
  '|-|-|',
  '[x]: /url',
  '\\',
  '***',
]

const hostileMarkdown = array(constantFrom(...HOSTILE_PARTS), {maxLength: 20}).map((parts) =>
  parts.join(''),
)

const QUOTE_BLOCK = ['CodeText', 'FencedCode', 'ListItem', 'BulletList', 'ListItem', 'BulletList']

test('formatFindingComment keeps the proof section out of each code block that the body opens', async () => {
  await assert(
    property(hostileMarkdown, (body) => {
      const comment = formatComment({body, proof})

      expect(blocksAround(comment, PROOF_OPEN)).toEqual(['HTMLBlock'])
    }),
  )
})

test('formatFindingComment keeps the end of the proof section out of each code block that the conclusion opens', async () => {
  await assert(
    property(hostileMarkdown, (conclusion) => {
      const comment = formatComment({proof: {quotes: proof.quotes, conclusion}})

      expect(blocksAround(comment, PROOF_CLOSE)).toEqual(['HTMLBlock'])
    }),
  )
})

test('formatFindingComment keeps each text of a quote in its place in the list', async () => {
  await assert(
    property(hostileMarkdown, hostileMarkdown, hostileMarkdown, (quote, claim, unresolvedPath) => {
      const comment = formatComment({
        proof: {
          quotes: [
            {claim, quote: `${quote}\n@someone <img src=x>`, unresolvedPath},
            {claim: 'The next claim.', quote: 'next()'},
          ],
          conclusion: 'The conclusion.',
        },
      })

      expect(blocksAround(comment, 'The next claim.')).toEqual([
        'StrongEmphasis',
        'Paragraph',
        'ListItem',
        'BulletList',
      ])
      expect(blocksAround(comment, '@someone <img src=x>')).toEqual(QUOTE_BLOCK)
      expect(blocksAround(comment, 'next()')).toEqual(QUOTE_BLOCK)
      expect(blocksAround(comment, 'The conclusion.')).toEqual(['Paragraph'])
      expect(blocksAround(comment, PROOF_CLOSE)).toEqual(['HTMLBlock'])
    }),
  )
})

test('readFingerprint ignores a marker that is not at the start of the comment', () => {
  expect(readFingerprint('text\n<!-- revision-city:0123456789abcdef -->')).toBeUndefined()
  expect(readFingerprint('<!-- revision-city:not-hex -->')).toBeUndefined()
})

test('fingerprintFinding changes with the end line and the text, but not with the start line', async () => {
  const fingerprint = await fingerprintFinding(finding)

  expect(fingerprint).toMatch(/^[0-9a-f]{16}$/)
  expect(await fingerprintFinding({...finding, startLine: finding.endLine - 1})).toBe(fingerprint)
  expect(await fingerprintFinding({...finding, endLine: finding.endLine + 1})).not.toBe(fingerprint)
  expect(await fingerprintFinding({...finding, body: 'Other'})).not.toBe(fingerprint)
})

test('readFindingHead reads the severity and the reviewer that the app wrote, not ones in the title', () => {
  const comment = formatComment({
    title: '**low** (comments): Leak',
    body: '**low** (comments): Leak',
  })

  expect(readFindingHead(comment)).toEqual({severity: 'high', reviewerId: 'security'})
})

test.each([
  {name: 'has no fingerprint first', body: '**high** (security): Leak'},
  {
    name: 'has text before the fingerprint',
    body: 'Note\n<!-- revision-city:0123456789abcdef -->\n\n**high** (security): Leak',
  },
  {
    name: 'has no reviewer line',
    body: '<!-- revision-city:0123456789abcdef -->\n\nLeak (security): x',
  },
  {
    name: 'has an unknown severity',
    body: '<!-- revision-city:0123456789abcdef -->\n\n**severe** (security): Leak',
  },
])('readFindingHead reads nothing from a comment that $name', ({body}) => {
  expect(readFindingHead(body)).toBeUndefined()
})

test('formatReviewBody points at the check when the findings are inline comments', () => {
  expect(formatReviewBody({findings: [finding, finding], inlineAccepted: true})).toBe(
    'Revision City posted 2 new findings. The Revision City check lists every finding.',
  )
})

test('formatReviewBody lists the findings when GitHub refused them as inline comments', () => {
  const body = formatReviewBody({
    findings: [{...finding, title: 'Ask @someone', startLine: 2, endLine: 5}],
    inlineAccepted: false,
  })

  expect(body).toBe(
    [
      'Revision City posted 1 new finding. GitHub did not accept inline comments on these lines:',
      '',
      `- **high** \`src/a.ts:2-5\` (security): Ask @${ZERO_WIDTH_SPACE}someone`,
    ].join('\n'),
  )
})

const review: PullRequestReview = {
  findings: [],
  failures: [],
  chunkReviewCount: 3,
  cachedCount: 1,
  usage: {promptTokens: 10, completionTokens: 5, costUsd: 0.0123},
  costs: [],
}

test('formatCheckRunOutput reports a clean review without a list', () => {
  expect(
    formatCheckRunOutput({
      outcome: {reported: [], unchecked: [], failed: false},
      review,
      notReviewed: [],
      postedCount: 0,
    }),
  ).toEqual({
    title: 'No findings',
    summary:
      '3 chunk reviews, 1 from saved results, cost $0.0123. 0 new findings posted. ' +
      'This check fails on a checked finding at high or above, on a failed chunk review, ' +
      'or on a file with a too-long diff line.',
  })
})

test('formatCheckRunOutput lists findings, failures, and files that were not reviewed', () => {
  const output = formatCheckRunOutput({
    outcome: {reported: [finding], unchecked: [], failed: true},
    review: {
      ...review,
      chunkReviewCount: 1,
      failures: [{path: 'src/b.ts', reviewerId: 'comments', error: 'Error: bad\nanswer'}],
    },
    notReviewed: [{path: 'src/@someone\r\n.json', reason: 'GitHub shows no text diff'}],
    lineTooLongCount: 2,
    postedCount: 1,
  })

  expect(output.title).toBe('1 finding, 1 failed chunk review, 2 files with a too-long line')
  expect(output.summary).toContain('1 chunk review, 1 from saved results')
  expect(output.summary).toContain('1 new finding posted.')
  expect(output.text).toBe(
    [
      '### Findings',
      '',
      '- **high** `src/a.ts:4` (security): Token leaks',
      '',
      '### Failed chunk reviews',
      '',
      '- `src/b.ts` (comments): `Error: bad answer`',
      '',
      '### Not reviewed',
      '',
      `- \`src/@${ZERO_WIDTH_SPACE}someone .json\`: GitHub shows no text diff`,
    ].join('\n'),
  )
})

test('formatCheckRunOutput lists unchecked findings last and counts them in the title', () => {
  const output = formatCheckRunOutput({
    outcome: {reported: [], unchecked: [{...finding, checked: false}], failed: false},
    review,
    notReviewed: [{path: 'image.png', reason: 'GitHub shows no text diff'}],
    postedCount: 0,
  })

  expect(output.title).toBe('1 unchecked finding')
  expect(output.text).toBe(
    [
      '### Not reviewed',
      '',
      '- `image.png`: GitHub shows no text diff',
      '',
      '### Not checked, so not posted',
      '',
      '- **high** `src/a.ts:4` (security): Token leaks',
    ].join('\n'),
  )
})

test('formatCheckRunOutput keeps each path with backticks inside its code span', () => {
  const output = formatCheckRunOutput({
    outcome: {
      reported: [{...finding, path: 'a`[x](https://example.com)`.ts'}],
      unchecked: [],
      failed: true,
    },
    review: {...review, failures: [{path: '``b', reviewerId: 'comments', error: 'Error'}]},
    notReviewed: [{path: 'c `', reason: 'GitHub shows no text diff'}],
    postedCount: 0,
  })

  expect(output.text).toContain(
    `- **high** \`\`a\`[x]${ZERO_WIDTH_SPACE}(https://example.com)\`.ts:4\`\` (security)`,
  )
  expect(output.text).toContain('- ``` ``b ``` (comments)')
  expect(output.text).toContain('- `` c ` ``: GitHub shows no text diff')
})

test('formatCheckRunOutput cuts a list longer than a check run can show', () => {
  const output = formatCheckRunOutput({
    outcome: {reported: [], unchecked: [], failed: false},
    review,
    notReviewed: Array.from({length: 3000}, (_, index) => ({
      path: `generated/file-${index}.json`,
      reason: 'GitHub shows no text diff',
    })),
    postedCount: 0,
  })

  expect(output.text?.length).toBeLessThanOrEqual(65_000)
  expect(output.text?.endsWith('\n\n(Cut: the list is longer than a check run can show.)')).toBe(
    true,
  )
})

test('formatCheckRunOutput puts the cost of each chunk review last in a table, total first', () => {
  const output = formatCheckRunOutput({
    outcome: {reported: [], unchecked: [], failed: false},
    review: {
      ...review,
      usage: {promptTokens: 5200, completionTokens: 390, costUsd: 0.0123},
      costs: [
        {
          path: 'a\\|b.ts',
          reviewerId: 'security',
          cached: true,
          usage: {promptTokens: 0, completionTokens: 0, costUsd: 0},
        },
        {
          path: 'src/b.ts',
          part: 2,
          reviewerId: 'comments',
          cached: false,
          usage: {promptTokens: 1200, completionTokens: 300, costUsd: 0.0081},
        },
        {
          path: 'src/@c.ts',
          reviewerId: 'security',
          cached: false,
          usage: {promptTokens: 4000, completionTokens: 90, costUsd: 0.0042},
        },
      ],
    },
    notReviewed: [{path: 'image.png', reason: 'GitHub shows no text diff'}],
    postedCount: 0,
  })

  expect(output.text).toBe(
    [
      '### Not reviewed',
      '',
      '- `image.png`: GitHub shows no text diff',
      '',
      '### Cost per chunk review',
      '',
      '| Cost | Chunk | Reviewer | Prompt tokens | Completion tokens |',
      '| ---: | --- | --- | ---: | ---: |',
      '| **$0.0123** | **Total** | | **5,200** | **390** |',
      '| $0.0081 | src\\/b\\.ts part 2 | comments | 1,200 | 300 |',
      `| $0.0042 | src\\/\\@${ZERO_WIDTH_SPACE}c\\.ts | security | 4,000 | 90 |`,
      '| $0.0000 | a\\\\\\|b\\.ts | security | saved result |  |',
    ].join('\n'),
  )
})
