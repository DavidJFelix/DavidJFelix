import {type FlagDefinitions, flagNamesOf} from '@davidjfelix/flags'

export const FLAGS = {
  'semantic-diff-tab': {
    description: 'Full Diff and Semantic Diff tabs above the files of a diff',
    defaults: {local: true, preview: true, production: false},
  },
} as const satisfies FlagDefinitions<string>

export type FlagName = keyof typeof FLAGS

export const FLAG_NAMES: readonly FlagName[] = flagNamesOf(FLAGS)
