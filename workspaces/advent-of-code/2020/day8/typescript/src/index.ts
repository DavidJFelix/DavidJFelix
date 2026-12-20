import fs from 'node:fs'
import _ from 'lodash'

const input: [string, number][] = fs
  .readFileSync('./input.txt', 'utf8')
  .split('\n')
  .map((instruction) => instruction.split(' '))
  .map(([operation, value]) => [operation, Number.parseInt(value)])

interface ProgramResult {
  didTerminate: boolean
  accumulator: number
}
function runProgram(instructions: [string, number][]): ProgramResult {
  const visitedInstructions: Set<number> = new Set()
  let accumulator = 0
  let instructionCursor = 0
  let isProgramNormal = true

  while (instructionCursor < input.length) {
    if (visitedInstructions.has(instructionCursor)) {
      isProgramNormal = false
      break
    }
    visitedInstructions.add(instructionCursor)
    const [operation, value] = instructions[instructionCursor]
    switch (operation) {
      case 'acc':
        accumulator += value
        instructionCursor += 1
        break
      case 'nop':
        instructionCursor += 1
        break
      case 'jmp':
        instructionCursor += value
    }
  }
  return {accumulator, didTerminate: isProgramNormal}
}

const {accumulator} = runProgram(input)

// Part 1
console.log(accumulator)

const {accumulator: accumulator2} = input
  .map(([operation, value], index, program) =>
    operation === 'nop'
      ? program.with(index, ['jmp', value])
      : operation === 'jmp'
        ? program.with(index, ['nop', value])
        : [],
  )
  .filter((program) => !_.isEmpty(program))
  .map((program) => runProgram(program))
  .find(({didTerminate}) => didTerminate) as ProgramResult

// Part 2
console.log(accumulator2)
