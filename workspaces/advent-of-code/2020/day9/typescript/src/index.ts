import fs from 'node:fs'
import {max, min} from 'lodash'

const input = fs
  .readFileSync('./input.txt', 'utf8')
  .split('\n')
  .map((line) => Number.parseInt(line))

function extractPreambles(list: number[]): [number, number[]][] {
  const codeList = list.slice(25)
  const preambleList = list
    .map((_value, index) => list.slice(index, index + 25))
    .slice(0, codeList.length)
  return codeList.map((code, index): [number, number[]] => [code, preambleList[index]])
}

function generatePreambleSumSet(preamble: number[]): Set<number> {
  return new Set(
    preamble
      .flatMap((left, i, list) => list.slice(i + 1).map((right) => [left, right]))
      .map((pair) => pair.reduce((a, b) => a + b)),
  )
}

const incorrectEntry = extractPreambles(input).find(
  ([val, preamble]) => !generatePreambleSumSet(preamble).has(val),
)
if (incorrectEntry === undefined) {
  throw new Error('every value is a sum of two numbers in its preamble')
}
const [incorrectValue] = incorrectEntry

// Part 1
console.log(incorrectValue)

interface BreakIncorrectValueParams {
  numbers: number[]
  target: number
}
function breakIncorrectValue({numbers, target}: BreakIncorrectValueParams): number | undefined {
  for (let first = 0; first < numbers.length - 1; first++) {
    for (let second = first + 1; second < numbers.length; second++) {
      const seq = numbers.slice(first, second)
      const sum = seq.reduce((a, b) => a + b)
      const smallest = min(seq)
      const largest = max(seq)
      if (sum === target && smallest !== undefined && largest !== undefined) {
        return smallest + largest
      }
    }
  }
  return undefined
}

// Part 2
console.log(breakIncorrectValue({numbers: input, target: incorrectValue}))
