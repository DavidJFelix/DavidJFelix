import {
  decodeFlagOverrides,
  encodeFlagOverrides,
  type FlagDefinitions,
  type FlagOverrides,
} from './flags'

/** The `type` of the WebSocket message that carries flag overrides. */
export const FLAG_OVERRIDES_MESSAGE_TYPE = 'flag-overrides'

/**
 * Gives the text of a WebSocket message that carries flag overrides. A browser cannot add headers
 * to a WebSocket, so a client sends this message after it connects.
 */
export function toFlagOverridesMessage<Name extends string>(
  overrides: FlagOverrides<Name> | ReadonlyMap<Name, boolean>,
): string {
  return JSON.stringify({
    type: FLAG_OVERRIDES_MESSAGE_TYPE,
    overrides: encodeFlagOverrides(overrides),
  })
}

interface ReadFlagOverridesMessageParams<Name extends string> {
  data: unknown
  definitions: FlagDefinitions<Name>
}

/**
 * Reads the overrides from the data of a WebSocket message. Gives `undefined` when the message is
 * not a flag overrides message, so a server can give every message to it first.
 */
export function readFlagOverridesMessage<Name extends string>({
  data,
  definitions,
}: ReadFlagOverridesMessageParams<Name>): ReadonlyMap<Name, boolean> | undefined {
  if (typeof data !== 'string') {
    return undefined
  }
  let message: unknown
  try {
    message = JSON.parse(data)
  } catch {
    return undefined
  }
  if (
    typeof message !== 'object' ||
    message === null ||
    !('type' in message) ||
    message.type !== FLAG_OVERRIDES_MESSAGE_TYPE
  ) {
    return undefined
  }
  const value =
    'overrides' in message && typeof message.overrides === 'string' ? message.overrides : undefined
  return decodeFlagOverrides({value, definitions})
}
