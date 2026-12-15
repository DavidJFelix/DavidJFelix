import {createServerFn} from '@tanstack/react-start'
import {getRequest} from '@tanstack/react-start/server'
import type {FlagName} from './flags'
import {resolveFlags} from './resolve-flags'

// A server function, so the flags come from the request on the Worker wherever
// the root loader runs.
export const loadFlags = createServerFn().handler((): readonly FlagName[] =>
  resolveFlags({request: getRequest()}),
)
