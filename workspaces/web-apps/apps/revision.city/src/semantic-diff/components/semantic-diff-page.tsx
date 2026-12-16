import {Collapsible} from '@ark-ui/react/collapsible'
import {type ReactNode, useId} from 'react'

import {css} from 'styled-system/css'
import type {FileClass} from '@/semantic-diff/lib/classify-file'
import {
  EFFECT_ORDER,
  type Effect,
  type InsideFilesEntry,
  type MovesAndRenamesEntry,
  type NonCodeFileClass,
  type PublicSurfaceRow,
  type SemanticDiffPage,
} from '@/semantic-diff/lib/semantic-diff-page'
import {CrossFileMoveRow} from './cross-file-move-row'
import {
  EFFECT_WORDS,
  EffectBadge,
  FileLineCountRow,
  InsideFileRow,
  InsideSymbolRow,
  MoveOrRenameRow,
  NotAnalyzedFileRow,
  PublicSurfaceFileRowView,
  PublicSurfaceSymbolRow,
  ROW_LIST_CLASS,
  type RowNavigation,
} from './semantic-diff-rows'

const OPEN_GROUP_MAX_ROW_COUNT = 8

const PAGE_CLASS = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '10',
  alignSelf: 'start',
  minW: '0',
  px: '3',
  py: '6',
})

const PART_CLASS = css({display: 'flex', flexDirection: 'column', gap: '3', minW: '0'})

const PART_HEADING_CLASS = css({fontSize: 'md', lineHeight: '[1.5rem]', fontWeight: 'semibold'})

const GROUP_CLASS = css({display: 'flex', flexDirection: 'column', gap: '2', minW: '0'})

const GROUP_HEADING_CLASS = css({
  display: 'flex',
  alignItems: 'baseline',
  gap: '2',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  fontWeight: 'medium',
})

const TEXT_CLASS = css({fontSize: 'sm', lineHeight: '[1.25rem]'})

const MUTED_TEXT_CLASS = css({
  color: 'diffs.muted.foreground',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
})

const COUNT_CLASS = css({color: 'diffs.muted.foreground', fontVariantNumeric: 'tabular-nums'})

const QUIET_BUTTON_CLASS = css({
  alignSelf: 'start',
  cursor: 'pointer',
  rounded: 'sm',
  color: 'diffs.muted.foreground',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  fontWeight: 'medium',
  textDecoration: 'underline',
  textUnderlineOffset: '[0.2em]',
  outline: 'none',
  _hover: {color: 'diffs.foreground'},
  _focusVisible: {boxShadow: '[0 0 0 2px var(--ring)]'},
})

interface SemanticDiffPageViewProps extends RowNavigation {
  onRetry: () => void
  page: SemanticDiffPage
}

export function SemanticDiffPageView({
  onRetry,
  onSelectItem,
  onSelectSymbol,
  page,
}: SemanticDiffPageViewProps) {
  const navigation = {onSelectItem, onSelectSymbol}
  return (
    <article className={PAGE_CLASS}>
      <Lead page={page} />
      <PublicSurfacePart {...navigation} page={page} />
      {page.movesAndRenames.length === 0 ? null : (
        <Part title="Moves and renames" description="Only a name or a place changed.">
          <ul className={ROW_LIST_CLASS}>
            {page.movesAndRenames.map((entry) =>
              entry.subject === 'crossFileMove' ? (
                <CrossFileMoveRow key={keyOfRow(entry)} {...navigation} row={entry} />
              ) : (
                <MoveOrRenameRow key={keyOfRow(entry)} {...navigation} entry={entry} />
              ),
            )}
          </ul>
        </Part>
      )}
      <InsideFilesPart {...navigation} entries={page.insideFiles} />
      <TestsDocsAndConfigPart onSelectItem={onSelectItem} page={page} />
      <NotAnalyzedPart onRetry={onRetry} onSelectItem={onSelectItem} page={page} />
    </article>
  )
}

const FILE_CLASS_WORDS: readonly {fileClass: FileClass; words: string}[] = [
  {fileClass: 'code', words: 'code'},
  {fileClass: 'test', words: 'tests'},
  {fileClass: 'docs', words: 'docs'},
  {fileClass: 'config', words: 'config'},
]

const LIST_FORMAT = new Intl.ListFormat('en', {type: 'conjunction'})

function countOf(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${many}`
}

function Lead({page}: {page: SemanticDiffPage}) {
  const {fileCount, publicSurfaceRowCountByEffect, changedLineCountByFileClass} = page.lead
  const changeCounts = [
    [page.publicSurface.length, 'change to the public surface', 'changes to the public surface'],
    [page.movesAndRenames.length, 'move or rename', 'moves and renames'],
    [page.insideFiles.length, 'change inside a file', 'changes inside files'],
  ] as const
  const changes = changeCounts.flatMap(([count, one, many]) =>
    count === 0 ? [] : [countOf(count, one, many)],
  )
  const lineCounts = FILE_CLASS_WORDS.flatMap(({fileClass, words}) => {
    const count = changedLineCountByFileClass[fileClass]
    return count === 0 ? [] : [`${count} in ${words}`]
  })
  const changedLineCount = Object.values(changedLineCountByFileClass).reduce((a, b) => a + b, 0)
  const {pendingFileCount} = page.notAnalyzed
  return (
    <header className={PART_CLASS}>
      <h2 className={css({fontSize: 'lg', lineHeight: '[1.75rem]', fontWeight: 'semibold'})}>
        What this diff changes
      </h2>
      <p className={TEXT_CLASS}>
        This diff changes {countOf(fileCount, 'file', 'files')}.
        {changes.length === 0 ? null : ` It has ${LIST_FORMAT.format(changes)}.`}
      </p>
      <div className={css({display: 'flex', flexDirection: 'column', gap: '2'})}>
        <ul
          aria-label="Public surface changes by effect"
          className={css({display: 'flex', flexWrap: 'wrap', columnGap: '4', rowGap: '2'})}
        >
          {EFFECT_ORDER.map((effect) => (
            <li key={effect} className={css({display: 'flex', alignItems: 'center', gap: '1.5'})}>
              <EffectBadge effect={effect} />
              <span className={css({fontSize: 'sm', fontVariantNumeric: 'tabular-nums'})}>
                {publicSurfaceRowCountByEffect[effect]}
              </span>
            </li>
          ))}
        </ul>
        <p aria-live="polite" className={MUTED_TEXT_CLASS}>
          {changedLineCount === 0
            ? 'No line changed.'
            : `${countOf(changedLineCount, 'changed line', 'changed lines')}: ${LIST_FORMAT.format(lineCounts)}.`}
          {pendingFileCount === 0
            ? null
            : ` Still reading ${countOf(pendingFileCount, 'file', 'files')}, so the counts can change.`}
        </p>
      </div>
    </header>
  )
}

interface PartProps {
  children: ReactNode
  description?: string
  title: string
}

function Part({children, description, title}: PartProps) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className={PART_CLASS}>
      <div>
        <h3 id={headingId} className={PART_HEADING_CLASS}>
          {title}
        </h3>
        {description === undefined ? null : <p className={MUTED_TEXT_CLASS}>{description}</p>}
      </div>
      {children}
    </section>
  )
}

interface RowGroupProps {
  children: ReactNode
  count: number
  foldName?: string
  note?: string
  title: string
}

function RowGroup({children, count, foldName, note, title}: RowGroupProps) {
  const headingId = useId()
  const list = (
    <ul aria-labelledby={headingId} className={ROW_LIST_CLASS}>
      {children}
    </ul>
  )
  return (
    <div className={GROUP_CLASS}>
      <div>
        <h4 id={headingId} className={GROUP_HEADING_CLASS}>
          {title}
          <span className={COUNT_CLASS}>{count}</span>
        </h4>
        {note === undefined ? null : <p className={MUTED_TEXT_CLASS}>{note}</p>}
      </div>
      {foldName === undefined || count <= OPEN_GROUP_MAX_ROW_COUNT ? (
        list
      ) : (
        <Collapsible.Root
          lazyMount
          className={css({display: 'flex', flexDirection: 'column', gap: '2'})}
        >
          <Collapsible.Trigger className={QUIET_BUTTON_CLASS}>
            <Collapsible.Context>
              {({open}) => (open ? `Hide the ${foldName}` : `Show ${count} ${foldName}`)}
            </Collapsible.Context>
          </Collapsible.Trigger>
          <Collapsible.Content>{list}</Collapsible.Content>
        </Collapsible.Root>
      )}
    </div>
  )
}

// Breaking and Unknown rows need a reader, so their groups never close.
const FOLD_NAMES: Readonly<Record<Effect, string | undefined>> = {
  breaking: undefined,
  unknown: undefined,
  additive: 'additive changes',
  compatible: 'compatible changes',
}

function PublicSurfacePart({page, ...navigation}: RowNavigation & {page: SemanticDiffPage}) {
  const groups = EFFECT_ORDER.flatMap((effect) => {
    const rows = page.publicSurface.filter((row) => row.effect === effect)
    return rows.length === 0 ? [] : [{effect, rows}]
  })
  const hasUnmarkedChanges = page.insideFiles.some(isUnmarkedEntry)
  return (
    <Part
      title="Public surface"
      description="What other files can use, and the effect of each change on the code that uses it."
    >
      {groups.length === 0 ? (
        <p className={TEXT_CLASS}>
          {hasUnmarkedChanges
            ? 'No change to a symbol that is known to be exported.'
            : 'No exported symbol changed.'}
        </p>
      ) : null}
      {groups.map(({effect, rows}) => (
        <RowGroup
          key={effect}
          count={rows.length}
          foldName={FOLD_NAMES[effect]}
          title={EFFECT_WORDS[effect]}
        >
          {rows.map((row) => (
            <PublicSurfaceRowView key={keyOfRow(row)} {...navigation} row={row} />
          ))}
        </RowGroup>
      ))}
    </Part>
  )
}

function keyOfRow(row: PublicSurfaceRow | MovesAndRenamesEntry | InsideFilesEntry): string {
  switch (row.subject) {
    case 'symbolChange':
      return `${row.file.itemId}:${row.change.type}:${row.change.kind}:${row.change.qualifiedName}`
    case 'crossFileMove':
      return `${row.added.file.itemId}:${row.subject}:${row.added.change.kind}:${row.added.change.qualifiedName}`
    default:
      return `${row.file.itemId}:${row.subject}`
  }
}

function PublicSurfaceRowView({row, ...navigation}: RowNavigation & {row: PublicSurfaceRow}) {
  if (row.subject === 'crossFileMove') {
    return <CrossFileMoveRow {...navigation} row={row} />
  }
  if (row.subject !== 'symbolChange') {
    return <PublicSurfaceFileRowView onSelectItem={navigation.onSelectItem} row={row} />
  }
  return (
    <PublicSurfaceSymbolRow
      {...navigation}
      change={row.change}
      effect={row.effect}
      itemId={row.file.itemId}
      nestedChangeCount={row.nestedChanges.length}
      path={row.file.path}
      reason={row.reason}
    />
  )
}

function InsideFilesPart({
  entries,
  ...navigation
}: RowNavigation & {entries: readonly InsideFilesEntry[]}) {
  if (entries.length === 0) {
    return null
  }
  const unmarkedEntries = entries.filter(isUnmarkedEntry)
  const hiddenEntries = entries.filter((entry) => !isUnmarkedEntry(entry))
  const renderEntry = (entry: InsideFilesEntry) =>
    entry.subject === 'symbolChange' ? (
      <InsideSymbolRow
        key={keyOfRow(entry)}
        {...navigation}
        change={entry.change}
        itemId={entry.file.itemId}
        nestedChangeCount={entry.nestedChanges.length}
        path={entry.file.path}
      />
    ) : (
      <InsideFileRow key={keyOfRow(entry)} entry={entry} onSelectItem={navigation.onSelectItem} />
    )
  return (
    <Part title="Inside files">
      {hiddenEntries.length === 0 ? null : (
        <RowGroup count={hiddenEntries.length} title="Not visible to other files">
          {hiddenEntries.map(renderEntry)}
        </RowGroup>
      )}
      {unmarkedEntries.length === 0 ? null : (
        <RowGroup
          count={unmarkedEntries.length}
          note="The page cannot tell whether other files can use these symbols."
          title="No export rule for this language yet"
        >
          {unmarkedEntries.map(renderEntry)}
        </RowGroup>
      )}
    </Part>
  )
}

function isUnmarkedEntry(entry: InsideFilesEntry): boolean {
  return entry.subject === 'symbolChange'
    ? entry.change.isExported === undefined
    : entry.unmarkedSymbolCount > 0
}

const NON_CODE_FILE_CLASSES: readonly {
  fileClass: NonCodeFileClass
  title: string
  foldName: string
}[] = [
  {fileClass: 'test', title: 'Tests', foldName: 'test files'},
  {fileClass: 'docs', title: 'Docs', foldName: 'docs files'},
  {fileClass: 'config', title: 'Config', foldName: 'config files'},
]

interface TestsDocsAndConfigPartProps {
  onSelectItem: (itemId: string) => void
  page: SemanticDiffPage
}

function TestsDocsAndConfigPart({onSelectItem, page}: TestsDocsAndConfigPartProps) {
  const groups = NON_CODE_FILE_CLASSES.filter(
    ({fileClass}) => page.testsDocsAndConfig[fileClass].length > 0,
  )
  if (groups.length === 0) {
    return null
  }
  return (
    <Part title="Tests, docs and config">
      {groups.map(({fileClass, title, foldName}) => {
        const files = page.testsDocsAndConfig[fileClass]
        const lineCount = page.lead.changedLineCountByFileClass[fileClass]
        return (
          <RowGroup
            key={fileClass}
            count={files.length}
            foldName={foldName}
            note={countOf(lineCount, 'changed line', 'changed lines')}
            title={title}
          >
            {files.map(({file, addedLineCount, deletedLineCount}) => (
              <FileLineCountRow
                key={file.itemId}
                addedLineCount={addedLineCount}
                deletedLineCount={deletedLineCount}
                itemId={file.itemId}
                onSelectItem={onSelectItem}
                path={file.path}
              />
            ))}
          </RowGroup>
        )
      })}
    </Part>
  )
}

interface NotAnalyzedPartProps {
  onRetry: () => void
  onSelectItem: (itemId: string) => void
  page: SemanticDiffPage
}

function NotAnalyzedPart({onRetry, onSelectItem, page}: NotAnalyzedPartProps) {
  const {files, pendingFileCount, failedFiles} = page.notAnalyzed
  if (files.length === 0 && pendingFileCount === 0 && failedFiles.length === 0) {
    return null
  }
  return (
    <Part title="Not analyzed">
      {files.length === 0 ? null : (
        <RowGroup count={files.length} title="No symbol changes to show">
          {files.map((file) => (
            <NotAnalyzedFileRow key={file.file.itemId} file={file} onSelectItem={onSelectItem} />
          ))}
        </RowGroup>
      )}
      {pendingFileCount === 0 ? null : (
        <p className={MUTED_TEXT_CLASS}>
          Still reading {countOf(pendingFileCount, 'file', 'files')}.
        </p>
      )}
      {failedFiles.length === 0 ? null : (
        <RowGroup count={failedFiles.length} title="Could not read">
          {failedFiles.map((file) => (
            <NotAnalyzedFileRow key={file.file.itemId} file={file} onSelectItem={onSelectItem} />
          ))}
        </RowGroup>
      )}
      {failedFiles.length === 0 ? null : (
        <button type="button" className={QUIET_BUTTON_CLASS} onClick={onRetry}>
          Retry
        </button>
      )}
    </Part>
  )
}
