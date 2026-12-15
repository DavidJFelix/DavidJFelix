import {createFlagHooks} from '@davidjfelix/flags/react'
import type {FlagName} from './flags'

export const {FlagsProvider, useIsFlagOn} = createFlagHooks<FlagName>()
