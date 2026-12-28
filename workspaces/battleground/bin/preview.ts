// The names that bin/deploy-preview.ts and bin/destroy-preview.ts share. Each
// pull request has its own Worker and its own folder in one preview bucket.

// Must match `env.preview.r2_buckets` in wrangler.jsonc.
export const previewBucket = 'battleground-preview-files'

export interface Preview {
  readonly worker: string
  // The slash keeps `pr-1/` from matching the files of `pr-12/`.
  readonly prefix: string
}

export const previewOf = (prNumber: string | undefined): Preview => {
  if (prNumber === undefined || !/^\d+$/.test(prNumber)) {
    throw new Error('PR_NUMBER must be set to the pull request number')
  }
  return {worker: `battleground-pr-${prNumber}`, prefix: `pr-${prNumber}/`}
}

export interface PreviewUrlParams {
  readonly output: string
  readonly worker: string
}

// Reads the address of the Worker from the output of `wrangler deploy`.
export const previewUrl = ({output, worker}: PreviewUrlParams): string => {
  const url = new RegExp(String.raw`https://${worker}\.[a-z0-9-]+\.workers\.dev`).exec(output)?.[0]
  if (url === undefined) {
    throw new Error(`wrangler printed no workers.dev address for ${worker}`)
  }
  return url
}
