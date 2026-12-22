// Sends one event to a Honeycomb dataset: https://docs.honeycomb.io/api/events/create-an-event
// The ingest key decides the Honeycomb environment.

export type HoneycombFetch = (url: URL, init: RequestInit) => Promise<Response>

export interface SendHoneycombEventParams {
  readonly key: string
  readonly dataset: string
  readonly fields: Readonly<Record<string, string | number | boolean>>
  readonly fetch: HoneycombFetch
}

// Returns null when Honeycomb accepts the event, else the problem. Never throws, so a failed send
// cannot change the result of the run that the event reports.
export async function sendHoneycombEvent({
  key,
  dataset,
  fields,
  fetch,
}: SendHoneycombEventParams): Promise<string | null> {
  try {
    const res = await fetch(
      new URL(`/1/events/${encodeURIComponent(dataset)}`, 'https://api.honeycomb.io'),
      {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-honeycomb-team': key},
        body: JSON.stringify(fields),
        signal: AbortSignal.timeout(10_000),
      },
    )
    return res.ok ? null : `Honeycomb answered HTTP ${res.status}`
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}
