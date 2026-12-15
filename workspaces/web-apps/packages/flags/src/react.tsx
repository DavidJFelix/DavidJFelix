import {createContext, type ReactNode, use} from 'react'

interface FlagsProviderProps<Name extends string> {
  on: readonly Name[]
  children: ReactNode
}

/** The React binding for the flags of one app. */
export interface FlagHooks<Name extends string> {
  /** Gives the flags that are on to the components inside it. */
  FlagsProvider: (props: FlagsProviderProps<Name>) => ReactNode
  /** Tells if a flag is on. Every flag is off outside a `FlagsProvider`. */
  useIsFlagOn: (name: Name) => boolean
}

/**
 * Makes the provider and the hook for the flag names of one app. Call it once in the app and export
 * the two. Resolve the flags on the server for each page load, and give them to the provider. Then
 * the server render and the first client render show the same flags.
 */
export function createFlagHooks<Name extends string>(): FlagHooks<Name> {
  const FlagsContext = createContext<readonly Name[]>([])
  return {
    FlagsProvider: ({on, children}) => <FlagsContext value={on}>{children}</FlagsContext>,
    useIsFlagOn: (name) => use(FlagsContext).includes(name),
  }
}
