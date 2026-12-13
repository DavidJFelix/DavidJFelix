export type FlagEnvironment = 'local' | 'preview' | 'production'

export interface FlagDefinition {
  readonly description: string
  readonly defaults: Readonly<Record<FlagEnvironment, boolean>>
}

export type FlagDefinitions<Name extends string> = Readonly<Record<Name, FlagDefinition>>

// A visitor's own overrides (./flag-overrides.ts) win over these defaults.
// Delete a flag here when its feature is done, and the type checker finds each
// read that is left.
export const FLAGS = {
  'semantic-diff-tab': {
    description: 'Full Diff and Semantic Diff tabs above the files of a diff',
    defaults: {local: true, preview: true, production: false},
  },
} as const satisfies FlagDefinitions<string>

export type FlagName = keyof typeof FLAGS

export function flagNamesOf<Name extends string>(definitions: FlagDefinitions<Name>): Name[] {
  return Object.keys(definitions).filter((key): key is Name => Object.hasOwn(definitions, key))
}

export const FLAG_NAMES: readonly FlagName[] = flagNamesOf(FLAGS)
