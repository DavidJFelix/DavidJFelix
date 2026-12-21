// Syncs djf.io's blog to its AT Protocol (standard.site) records on bsky.social:
// one site.standard.publication (committed-constant TID rkey) plus one
// site.standard.document per post (server-assigned TID rkey, matched to the post
// by its `path`). Idempotent and non-destructive: it upserts the publication and
// creates missing / updates existing documents, but never deletes -- migrating
// or pruning legacy records is a manual step. Safe to run on every deploy.
// Reuses the helpers and reconcile planner the site renders with
// (../src/lib/standard-site.ts); writes nothing back to the repo.
//
// Auth uses ATPROTO_APP_PASSWORD (a Bluesky app password -- never committed);
// the DID is public and lives in the shared module.
// Run: mise run sync-standard-site.

import {readdir, readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {AtpAgent} from '@atproto/api'
import matter from 'gray-matter'
import * as z from 'zod'
import {
  ATPROTO_DID,
  DOCUMENT_COLLECTION,
  documentPath,
  type ExistingRecord,
  PUBLICATION,
  PUBLICATION_COLLECTION,
  PUBLICATION_RKEY,
  planDocumentActions,
  publicationUri,
  rkeyFromUri,
} from '../src/lib/standard-site'

const BLOG_DIR = fileURLToPath(new URL('../src/content/blog', import.meta.url))
// The extensions the blog collection loads (src/content.config.ts).
const POST_FILE = /^(.+)\.mdx?$/u

const frontmatterSchema = z.object({
  title: z.string(),
  description: z.string(),
  date: z.union([z.string(), z.date()]),
  tags: z.array(z.string()).optional(),
})

type Frontmatter = z.infer<typeof frontmatterSchema>

async function loadPosts(): Promise<Array<{slug: string; data: Frontmatter}>> {
  const entries = await readdir(BLOG_DIR, {recursive: true})
  const posts = entries.flatMap((entry) => {
    const slug = POST_FILE.exec(entry)?.[1]
    return slug === undefined ? [] : [{entry, slug}]
  })
  return Promise.all(
    posts.map(async ({entry, slug}) => {
      const raw = await readFile(`${BLOG_DIR}/${entry}`, 'utf8')
      return {slug, data: frontmatterSchema.parse(matter(raw).data)}
    }),
  )
}

async function connect(): Promise<AtpAgent> {
  const password = process.env.ATPROTO_APP_PASSWORD
  if (!password) {
    throw new Error('ATPROTO_APP_PASSWORD is not set; cannot sync standard.site records.')
  }
  const agent = new AtpAgent({service: 'https://bsky.social'})
  await agent.login({identifier: 'djf.io', password})
  // Guard against a wrong account or a typo'd DID before any write.
  if (agent.session?.did !== ATPROTO_DID) {
    throw new Error(
      `Logged in as ${agent.session?.did}, expected ${ATPROTO_DID}; refusing to write.`,
    )
  }
  return agent
}

// Each page asks for the next one with the cursor it returned.
async function listExisting(
  agent: AtpAgent,
  collection: string,
  cursor?: string,
): Promise<Array<ExistingRecord>> {
  const {data} = await agent.com.atproto.repo.listRecords({
    repo: ATPROTO_DID,
    collection,
    limit: 100,
    cursor,
  })
  const records = data.records.map((record) => {
    const {path, site} = record.value
    return {
      rkey: rkeyFromUri(record.uri),
      path: typeof path === 'string' ? path : undefined,
      site: typeof site === 'string' ? site : undefined,
    }
  })
  return data.cursor
    ? [...records, ...(await listExisting(agent, collection, data.cursor))]
    : records
}

function documentRecord(slug: string, data: Frontmatter): Record<string, unknown> {
  return {
    $type: DOCUMENT_COLLECTION,
    // The publication's AT-URI: document.site must be at://{did}/{collection}/{rkey}
    // (a bare url is rejected by the validator). publicationUri() is djf.io's
    // publication -- the one whose url is PUBLICATION.url.
    site: publicationUri(),
    title: data.title,
    publishedAt: new Date(data.date).toISOString(),
    path: documentPath(slug),
    description: data.description,
    ...(data.tags ? {tags: data.tags} : {}),
  }
}

async function syncPublication(agent: AtpAgent): Promise<void> {
  // putRecord upserts at the committed-constant rkey; the legacy `self` record,
  // if any, is left for manual cleanup.
  await agent.com.atproto.repo.putRecord({
    repo: ATPROTO_DID,
    collection: PUBLICATION_COLLECTION,
    rkey: PUBLICATION_RKEY,
    record: {
      $type: PUBLICATION_COLLECTION,
      url: PUBLICATION.url,
      name: PUBLICATION.name,
      description: PUBLICATION.description,
      preferences: {showInDiscover: PUBLICATION.showInDiscover},
    },
  })
  console.log(`put publication '${PUBLICATION_RKEY}'`)
}

async function syncDocuments(agent: AtpAgent): Promise<number> {
  const posts = await loadPosts()
  const existing = await listExisting(agent, DOCUMENT_COLLECTION)
  const desired = posts.map(({slug, data}) => ({
    slug,
    path: documentPath(slug),
    record: documentRecord(slug, data),
  }))
  // Sequential on purpose: gentle on the PDS and keeps log output ordered.
  for (const action of planDocumentActions(existing, desired, publicationUri())) {
    if (action.kind === 'create') {
      // No rkey -> the PDS assigns a TID.
      // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time keeps the PDS from rate limiting the sync
      await agent.com.atproto.repo.createRecord({
        repo: ATPROTO_DID,
        collection: DOCUMENT_COLLECTION,
        record: action.record,
      })
      console.log(`created document '${action.slug}'`)
    } else {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one write at a time keeps the PDS from rate limiting the sync
      await agent.com.atproto.repo.putRecord({
        repo: ATPROTO_DID,
        collection: DOCUMENT_COLLECTION,
        rkey: action.rkey,
        record: action.record,
      })
      console.log(`updated document '${action.slug}' ('${action.rkey}')`)
    }
  }
  return posts.length
}

const agent = await connect()
await syncPublication(agent)
const count = await syncDocuments(agent)
console.log(`done: 1 publication + ${count} document(s)`)
