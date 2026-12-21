import fs from 'node:fs'
import _ from 'lodash'

const input = fs
  .readFileSync('./input.txt', 'utf8')
  .split('\n')
  .map((line) => {
    const [outer, ...contents] = line.slice(0, -1).split(/ contain |, /)
    return {
      outer,
      contents: contents.filter((bag) => bag !== 'no other bags'),
    }
  })
  .map(({outer, contents}) => ({
    outer: outer.replace(/ bags?/, ''),
    contents: contents.map((bag) => {
      const [count, type] = bag.replace(/ bags?/, '').split(/ (.+)/)
      return {count: Number.parseInt(count), type}
    }),
  }))

const invertedGraph = _.mapValues(
  _.groupBy(
    input.flatMap((bag) => bag.contents.map(({type}) => ({inner: type, outer: bag.outer}))),
    'inner',
  ),
  (edges) => edges.map(({outer}) => outer),
)

interface DepthExpandParams {
  graph: Record<string, string[]>
  key: string
}
function depthExpand({graph, key}: DepthExpandParams): string[] {
  return _.get(graph, key, [] as string[]).flatMap((inner) =>
    [inner].concat(depthExpand({graph, key: inner})),
  )
}

// Deduplicate
const bags = Array.from(new Set(depthExpand({graph: invertedGraph, key: 'shiny gold'})))

// Part 1
console.log(bags.length)

const containsGraph = Object.fromEntries(
  input.map(({outer, contents}) => [
    outer,
    Object.fromEntries(contents.map(({count, type}) => [type, count])),
  ]),
)

interface DepthCountBagsParams {
  graph: Record<string, Record<string, number>>
  key: string
  multiplier: number
}
function depthCountBags({graph, key, multiplier}: DepthCountBagsParams): number {
  return Object.entries(_.get(graph, key, {} as Record<string, number>)).reduce(
    (accumulator, [bag, count]: [string, number]) =>
      accumulator + multiplier * (count + depthCountBags({graph, key: bag, multiplier: count})),
    0,
  )
}

// Part 2
console.log(depthCountBags({graph: containsGraph, key: 'shiny gold', multiplier: 1}))
