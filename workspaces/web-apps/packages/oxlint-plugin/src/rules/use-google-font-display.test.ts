import {testRule} from '../test-rule.ts'
import {useGoogleFontDisplay} from './use-google-font-display.ts'

testRule({
  name: 'use-google-font-display',
  rule: useGoogleFontDisplay,
  filename: 'file.jsx',
  valid: [
    'a = <link href="https://fonts.googleapis.com/css2?family=K&display=swap" />',
    'a = <link href="https://fonts.googleapis.com/css2?family=K&display=optional" />',
    'a = <link href="https://fonts.googleapis.com/css2?family=K&amp;display=swap" />',
    'a = <link href="https://fonts.googleapis.com" rel="preconnect" />',
    'a = <link href="https://fonts.googleapis.com/icon?family=K" />',
    'a = <link href="/a.css" />',
    'a = <link href={a} />',
    `a = <link href={\`https://fonts.googleapis.com/css2?family=\${a}\`} />`,
    'a = <link href />',
    'a = <link {...b} />',
    'a = <a href="https://fonts.googleapis.com/css2?family=K" />',
  ],
  invalid: [
    'a = <link href="https://fonts.googleapis.com/css2?family=K" />',
    'a = <link href="https://fonts.googleapis.com/css?family=K" />',
    'a = <link href="https://fonts.googleapis.com/css2?family=K&display=auto" />',
    'a = <link href="https://fonts.googleapis.com/css2?family=K&display=block" />',
    'a = <link href="https://fonts.googleapis.com/css2?family=K&display=fallback" />',
    'a = <link href="https://fonts.googleapis.com/css2?family=K&display=sawp" />',
    'a = <link href="https://fonts.googleapis.com/css2?family=K&display=" />',
    'a = <link href={"https://fonts.googleapis.com/css2?family=K"} />',
    'a = <link href={`https://fonts.googleapis.com/css2?family=K`} />',
  ],
})
