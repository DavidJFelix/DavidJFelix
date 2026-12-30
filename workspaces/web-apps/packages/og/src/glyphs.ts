// The code points of the Inter `latin` subset that every runtime loads, in
// the form of the CSS `unicode-range` in `@fontsource/inter/latin.css`.
// This module imports no font and no wasm, so page head code can call it.
export const INTER_LATIN_RANGES =
  'U+0,U+20-7E,U+A0-AC,U+AE-FF,U+131,U+152-153,U+1D5-1D8,U+1DB-1DC,U+1DE-1DF,U+1FA-1FB,U+22A-22D,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+300-304,U+308-30A,U+323,U+327,U+1E08-1E09,U+1E2E-1E2F,U+1E4C-1E4F,U+1EA0-1EA1,U+1EA4-1EAD,U+1EB8-1EB9,U+1EBE-1EC7,U+1ECC-1ECD,U+1ED0-1ED9,U+2002,U+2009,U+200B,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2191,U+2193,U+2212,U+FEFF'

interface CodePointRange {
  first: number
  last: number
}

const parseRange = (range: string): CodePointRange => {
  const [first = '', last = first] = range.replace('U+', '').split('-')
  return {first: Number.parseInt(first, 16), last: Number.parseInt(last, 16)}
}

const RANGES: readonly CodePointRange[] = INTER_LATIN_RANGES.split(',').map(parseRange)

const isDrawable = (codePoint: number): boolean =>
  RANGES.some(({first, last}) => codePoint >= first && codePoint <= last)

// True when the card font has a glyph for each character of the text. The
// card draws a box in place of a character that it cannot draw.
export function canDrawText(text: string): boolean {
  return Array.from(text).every((character) => isDrawable(character.codePointAt(0) ?? 0))
}
