import {createContext, type ReactNode, use} from 'react'
import type {FlagName} from './flags'

const FlagsContext = createContext<readonly FlagName[]>([])

interface FlagsProviderProps {
  on: readonly FlagName[]
  children: ReactNode
}

export function FlagsProvider({on, children}: FlagsProviderProps) {
  return <FlagsContext value={on}>{children}</FlagsContext>
}

export function useIsFlagOn(name: FlagName): boolean {
  return use(FlagsContext).includes(name)
}
