import {type CSSProperties, Fragment, memo, type ReactNode, useCallback} from 'react'

import {css} from 'styled-system/css'
import type {
  NarrativeFailedFile,
  NarrativeMovedFileEntry,
  NarrativeSymbolChangeEntry,
  NoSymbolChangesReason,
} from '@/semantic-diff/lib/narrative'
import type {
  Effect,
  EffectReason,
  InsideNewOrDeletedFileEntry,
  NotAnalyzedFile,
  PublicSurfaceFileRow,
} from '@/semantic-diff/lib/semantic-diff-page'
import type {SymbolSelection} from '@/symbols/components/symbol-changes-list'
import {CHANGE_STYLES, KIND_LABELS} from '@/symbols/lib/change-presentation'
import type {SymbolChange} from '@/symbols/lib/code-symbol'

export const EFFECT_WORDS: Readonly<Record<Effect, string>> = {
  breaking: 'Breaking',
  unknown: 'Unknown',
  additive: 'Additive',
  compatible: 'Compatible',
}

type BadgeStyle = CSSProperties & {readonly '--badge-tint': string}

// The text keeps the foreground color of the code theme, so it reads on every theme.
const EFFECT_BADGE_STYLES: Readonly<Record<Effect, BadgeStyle>> = {
  breaking: {'--badge-tint': 'var(--diffs-comment-del-fg, oklch(0.645 0.246 16.439))'},
  unknown: {'--badge-tint': 'oklch(0.769 0.188 70.08)'},
  additive: {'--badge-tint': 'var(--diffs-comment-add-fg, oklch(0.696 0.17 162.48))'},
  compatible: {'--badge-tint': 'var(--muted-foreground)'},
}

const CHANGE_BADGE_STYLE: BadgeStyle = {'--badge-tint': 'var(--muted-foreground)'}

const BADGE_CLASS = css({
  flexShrink: '0',
  color: 'diffs.foreground',
  rounded: 'full',
  borderWidth: '1px',
  borderColor: '[color-mix(in oklab, var(--badge-tint) 45%, transparent)]',
  bg: '[color-mix(in oklab, var(--badge-tint) 16%, transparent)]',
  px: '1.5',
  py: '0.5',
  fontSize: '[10px]',
  lineHeight: 'none',
  fontWeight: 'medium',
  letterSpacing: 'wide',
  textTransform: 'uppercase',
})

export function EffectBadge({effect}: {effect: Effect}) {
  return (
    <span className={BADGE_CLASS} style={EFFECT_BADGE_STYLES[effect]}>
      {EFFECT_WORDS[effect]}
    </span>
  )
}

export function ChangeBadge({label}: {label: string}) {
  return (
    <span className={BADGE_CLASS} style={CHANGE_BADGE_STYLE}>
      {label}
    </span>
  )
}

export const ROW_LIST_CLASS = css({
  overflow: 'hidden',
  rounded: 'diffs.lg',
  borderWidth: '1px',
  borderColor: 'var(--diffs-card-border, rgb(0 0 0 / 0.1))',
  bg: 'var(--diffs-card-bg, var(--card))',
  _dark: {borderColor: 'var(--diffs-card-border, rgb(255 255 255 / 0.15))'},
  '& > li + li': {
    borderTopWidth: '1px',
    borderColor: 'var(--diffs-card-border, rgb(0 0 0 / 0.1))',
    _dark: {borderColor: 'var(--diffs-card-border, rgb(255 255 255 / 0.15))'},
  },
})

const ROW_CLASS = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  px: '3',
  py: '2.5',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
  '&:has(> div > button:hover)': {bg: 'var(--diffs-card-hover-bg, rgb(0 0 0 / 0.04))'},
})

const ROW_HEAD_CLASS = css({display: 'flex', alignItems: 'baseline', gap: '2', minW: '0'})

// The `::after` box covers the whole row, so the row is one control.
const ROW_BUTTON_CLASS = css({
  display: 'flex',
  flex: '1',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: '2',
  minW: '0',
  cursor: 'pointer',
  textAlign: 'start',
  outline: 'none',
  _after: {content: '""', position: 'absolute', inset: '0'},
  _focusVisible: {_after: {boxShadow: '[inset 0 0 0 2px var(--ring)]'}},
})

const NAME_CLASS = css({
  fontFamily: 'diffs.mono',
  fontSize: 'xs',
  fontWeight: 'medium',
  overflowWrap: 'anywhere',
})

export const KIND_CLASS = css({color: 'diffs.muted.foreground', fontSize: 'xs'})

const PATH_CLASS = css({
  flexBasis: {base: 'full', md: 'auto'},
  ms: {md: 'auto'},
  color: 'diffs.muted.foreground',
  fontFamily: 'diffs.mono',
  fontSize: 'xs',
  overflowWrap: 'anywhere',
})

const DETAIL_CLASS = css({color: 'diffs.muted.foreground', overflowWrap: 'anywhere'})

export const DECLARATION_CLASS = css({
  m: '0',
  fontFamily: 'diffs.mono',
  fontSize: 'xs',
  lineHeight: '[1.125rem]',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
})

const DECLARATION_PAIR_CLASS = css({
  display: 'grid',
  gridTemplateColumns: '[auto minmax(0, 1fr)]',
  columnGap: '3',
  rowGap: '1',
  alignItems: 'baseline',
  '& dt': {color: 'diffs.muted.foreground', fontSize: 'xs'},
})

export function Code({children}: {children: ReactNode}) {
  return <code className={NAME_CLASS}>{children}</code>
}

export function RowItem({children}: {children: ReactNode}) {
  return <li className={ROW_CLASS}>{children}</li>
}

export function RowHead({children}: {children: ReactNode}) {
  return <div className={ROW_HEAD_CLASS}>{children}</div>
}

function Path({path}: {path: string}) {
  return <span className={PATH_CLASS}>{path}</span>
}

export function Detail({children}: {children: ReactNode}) {
  return <p className={DETAIL_CLASS}>{children}</p>
}

export interface RowNavigation {
  onSelectItem: (itemId: string) => void
  onSelectSymbol: (selection: SymbolSelection) => void
}

interface OpenItemButtonProps {
  children: ReactNode
  itemId: string
  onSelectItem: (itemId: string) => void
}

function OpenItemButton({children, itemId, onSelectItem}: OpenItemButtonProps) {
  const handleClick = useCallback(() => {
    onSelectItem(itemId)
  }, [itemId, onSelectItem])
  return (
    <button type="button" className={ROW_BUTTON_CLASS} onClick={handleClick}>
      {children}
    </button>
  )
}

interface OpenSymbolButtonProps extends RowNavigation {
  change: SymbolChange
  children: ReactNode
  itemId: string
}

export function OpenSymbolButton({
  change,
  children,
  itemId,
  onSelectItem,
  onSelectSymbol,
}: OpenSymbolButtonProps) {
  const handleClick = useCallback(() => {
    const isDeleted = change.type === 'deleted'
    const lineNumber = isDeleted ? change.oldRange?.startLine : change.newRange?.startLine
    if (lineNumber === undefined) {
      onSelectItem(itemId)
      return
    }
    onSelectSymbol({itemId, lineNumber, side: isDeleted ? 'deletions' : 'additions'})
  }, [change, itemId, onSelectItem, onSelectSymbol])
  return (
    <button type="button" className={ROW_BUTTON_CLASS} onClick={handleClick}>
      {children}
    </button>
  )
}

function SymbolName({change}: {change: SymbolChange}) {
  return (
    <>
      <Code>{change.qualifiedName}</Code>{' '}
      <span className={KIND_CLASS}>{KIND_LABELS[change.kind]}</span>
    </>
  )
}

interface SymbolChangeRowProps extends RowNavigation {
  change: SymbolChange
  itemId: string
  nestedChangeCount: number
  path: string
}

interface PublicSurfaceSymbolRowProps extends SymbolChangeRowProps {
  effect: Effect
  reason: EffectReason
}

export const PublicSurfaceSymbolRow = memo(function PublicSurfaceSymbolRow({
  change,
  effect,
  itemId,
  nestedChangeCount,
  onSelectItem,
  onSelectSymbol,
  path,
  reason,
}: PublicSurfaceSymbolRowProps) {
  return (
    <RowItem>
      <RowHead>
        <EffectBadge effect={effect} />
        <OpenSymbolButton
          change={change}
          itemId={itemId}
          onSelectItem={onSelectItem}
          onSelectSymbol={onSelectSymbol}
        >
          <SymbolName change={change} /> <Path path={path} />
        </OpenSymbolButton>
      </RowHead>
      <Detail>
        <SymbolReason change={change} reason={reason} />
      </Detail>
      <NestedChangeCount change={change} count={nestedChangeCount} />
      <Declarations change={change} reason={reason} />
    </RowItem>
  )
})

interface SymbolReasonProps {
  change: SymbolChange
  reason: EffectReason
}

function SymbolReason({change, reason}: SymbolReasonProps) {
  const previousName = <Code>{change.previousQualifiedName}</Code>
  const hasOldName = change.type === 'renamed' || change.type === 'moved'
  const exportChangeStart = hasOldName ? (
    <>
      {change.type === 'renamed' ? 'Renamed' : 'Moved'} from {previousName} and
    </>
  ) : (
    'The symbol is'
  )
  const nameBefore = hasOldName ? previousName : 'it'
  switch (reason) {
    case 'symbolIsNew':
      return 'The symbol is new.'
    case 'symbolIsGone':
      return 'The symbol was removed, so code that names it stops working.'
    case 'nowExported':
      return (
        <>
          {exportChangeStart} now exported. No other file could name {nameBefore} before.
        </>
      )
    case 'noLongerExported':
      return (
        <>
          {exportChangeStart} no longer exported, so code in another file that names {nameBefore}{' '}
          stops working.
        </>
      )
    case 'oldNameIsGone':
      return (
        <>
          Renamed from {previousName}, so code that uses the old name must change.
          {change.bodyChanged === true ? ' Its code changed too.' : null}
        </>
      )
    case 'noRuleForMove':
      return <>Moved from {previousName} to another parent. No rule knows the effect on callers.</>
    case 'declarationIsSame':
      return 'The declaration is the same, so callers do not need to change.'
    case 'declarationChanged':
      return 'The declaration changed. No rule knows whether callers must change.'
    case 'codeChanged':
      return 'The code changed. For this kind of symbol, the declaration does not tell the effect.'
    default:
      return null
  }
}

function NestedChangeCount({change, count}: {change: SymbolChange; count: number}) {
  if (count === 0) {
    return null
  }
  const isNew = change.type === 'added'
  if (count === 1) {
    return <Detail>1 symbol inside it {isNew ? 'is new' : 'was removed'} too.</Detail>
  }
  return (
    <Detail>
      {count} symbols inside it {isNew ? 'are new' : 'were removed'} too.
    </Detail>
  )
}

function Declarations({change, reason}: SymbolReasonProps) {
  const {oldDeclaration, newDeclaration} = change
  if (
    reason === 'declarationChanged' &&
    oldDeclaration !== undefined &&
    newDeclaration !== undefined
  ) {
    return (
      <dl className={DECLARATION_PAIR_CLASS}>
        <dt>Before</dt>
        <dd>
          <pre className={DECLARATION_CLASS}>{oldDeclaration}</pre>
        </dd>
        <dt>After</dt>
        <dd>
          <pre className={DECLARATION_CLASS}>{newDeclaration}</pre>
        </dd>
      </dl>
    )
  }
  const declaration = change.type === 'deleted' ? oldDeclaration : newDeclaration
  return declaration === undefined ? null : <pre className={DECLARATION_CLASS}>{declaration}</pre>
}

interface PublicSurfaceFileRowViewProps {
  onSelectItem: (itemId: string) => void
  row: PublicSurfaceFileRow
}

export function PublicSurfaceFileRowView({onSelectItem, row}: PublicSurfaceFileRowViewProps) {
  const lastIndex = row.exportedSymbolNames.length - 1
  return (
    <RowItem>
      <RowHead>
        <EffectBadge effect={row.effect} />
        <OpenItemButton itemId={row.file.itemId} onSelectItem={onSelectItem}>
          <Code>{row.file.path}</Code>
        </OpenItemButton>
      </RowHead>
      <Detail>
        {row.subject === 'newFile'
          ? 'The file is new, and it exports '
          : 'The file was deleted, and its exports went with it: '}
        {row.exportedSymbolNames.map((name, index) => (
          <Fragment key={name}>
            {index === 0 ? null : index === lastIndex ? ' and ' : ', '}
            <Code>{name}</Code>
          </Fragment>
        ))}
        .
      </Detail>
    </RowItem>
  )
}

interface MoveOrRenameRowProps extends RowNavigation {
  entry: NarrativeSymbolChangeEntry | NarrativeMovedFileEntry
}

export const MoveOrRenameRow = memo(function MoveOrRenameRow({
  entry,
  onSelectItem,
  onSelectSymbol,
}: MoveOrRenameRowProps) {
  if (entry.subject === 'movedFile') {
    return (
      <RowItem>
        <RowHead>
          <ChangeBadge label={CHANGE_STYLES.moved.label} />
          <OpenItemButton itemId={entry.file.itemId} onSelectItem={onSelectItem}>
            <FromTo from={entry.file.previousPath} to={entry.file.path} />
          </OpenItemButton>
        </RowHead>
        <Detail>The content of the file is the same.</Detail>
      </RowItem>
    )
  }
  const {change, file} = entry
  return (
    <RowItem>
      <RowHead>
        <ChangeBadge label={CHANGE_STYLES[change.type].label} />
        <OpenSymbolButton
          change={change}
          itemId={file.itemId}
          onSelectItem={onSelectItem}
          onSelectSymbol={onSelectSymbol}
        >
          <FromTo from={change.previousQualifiedName} to={change.qualifiedName} />{' '}
          <span className={KIND_CLASS}>{KIND_LABELS[change.kind]}</span> <Path path={file.path} />
        </OpenSymbolButton>
      </RowHead>
      <Detail>{change.type === 'moved' ? describeMove(change) : 'Only the name changed.'}</Detail>
    </RowItem>
  )
})

function describeMove({oldRange, newRange}: SymbolChange): string {
  return oldRange === undefined || newRange === undefined
    ? 'Its code is the same.'
    : `It moved from line ${oldRange.startLine} to line ${newRange.startLine}, and its code is the same.`
}

export function FromTo({from, to}: {from: string | undefined; to: string}) {
  if (from === undefined) {
    return <Code>{to}</Code>
  }
  return (
    <span>
      <Code>{from}</Code> to <Code>{to}</Code>
    </span>
  )
}

export const InsideSymbolRow = memo(function InsideSymbolRow({
  change,
  itemId,
  nestedChangeCount,
  onSelectItem,
  onSelectSymbol,
  path,
}: SymbolChangeRowProps) {
  return (
    <RowItem>
      <RowHead>
        <ChangeBadge label={CHANGE_STYLES[change.type].label} />
        <OpenSymbolButton
          change={change}
          itemId={itemId}
          onSelectItem={onSelectItem}
          onSelectSymbol={onSelectSymbol}
        >
          <SymbolName change={change} /> <Path path={path} />
        </OpenSymbolButton>
      </RowHead>
      {change.type === 'renamed' || change.type === 'moved' ? (
        <Detail>
          {change.type === 'renamed' ? 'Renamed' : 'Moved'} from{' '}
          <Code>{change.previousQualifiedName}</Code>, and its code changed.
        </Detail>
      ) : null}
      <NestedChangeCount change={change} count={nestedChangeCount} />
    </RowItem>
  )
})

interface InsideFileRowProps {
  entry: InsideNewOrDeletedFileEntry
  onSelectItem: (itemId: string) => void
}

export function InsideFileRow({entry, onSelectItem}: InsideFileRowProps) {
  const isNew = entry.subject === 'newFile'
  const isUnmarked = entry.unmarkedSymbolCount > 0
  const count = isUnmarked ? entry.unmarkedSymbolCount : entry.unexportedSymbolCount
  const symbols = count === 1 ? '1 symbol' : `${count} symbols`
  return (
    <RowItem>
      <RowHead>
        <ChangeBadge label={isNew ? CHANGE_STYLES.added.label : CHANGE_STYLES.deleted.label} />
        <OpenItemButton itemId={entry.file.itemId} onSelectItem={onSelectItem}>
          <Code>{entry.file.path}</Code>
        </OpenItemButton>
      </RowHead>
      <Detail>{describeFileSymbols({isNew, isUnmarked, symbols})}</Detail>
    </RowItem>
  )
}

interface DescribeFileSymbolsParams {
  isNew: boolean
  isUnmarked: boolean
  symbols: string
}

function describeFileSymbols({isNew, isUnmarked, symbols}: DescribeFileSymbolsParams): string {
  if (isUnmarked) {
    return isNew ? `It has ${symbols}.` : `It had ${symbols}.`
  }
  return isNew
    ? `It has ${symbols} that no other file can name.`
    : `It had ${symbols} that no other file could name.`
}

const LINE_COUNTS_CLASS = css({
  display: 'inline-flex',
  gap: '1.5',
  ms: 'auto',
  fontFamily: 'diffs.mono',
  fontSize: 'xs',
  fontVariantNumeric: 'tabular-nums',
})

const ADDED_COUNT_CLASS = css({
  color: 'var(--diffs-comment-add-fg, #047857)',
  _dark: {color: 'var(--diffs-comment-add-fg, #34d399)'},
})

const DELETED_COUNT_CLASS = css({
  color: 'var(--diffs-comment-del-fg, #be123c)',
  _dark: {color: 'var(--diffs-comment-del-fg, #fb7185)'},
})

const SCREEN_READER_ONLY_CLASS = css({srOnly: true})

interface FileLineCountRowProps {
  addedLineCount: number
  deletedLineCount: number
  itemId: string
  onSelectItem: (itemId: string) => void
  path: string
}

export const FileLineCountRow = memo(function FileLineCountRow({
  addedLineCount,
  deletedLineCount,
  itemId,
  onSelectItem,
  path,
}: FileLineCountRowProps) {
  return (
    <RowItem>
      <RowHead>
        <OpenItemButton itemId={itemId} onSelectItem={onSelectItem}>
          <Code>{path}</Code>{' '}
          <span aria-hidden="true" className={LINE_COUNTS_CLASS}>
            {addedLineCount === 0 ? null : (
              <span className={ADDED_COUNT_CLASS}>+{addedLineCount}</span>
            )}
            {deletedLineCount === 0 ? null : (
              <span className={DELETED_COUNT_CLASS}>−{deletedLineCount}</span>
            )}
          </span>{' '}
          <span className={SCREEN_READER_ONLY_CLASS}>
            {addedLineCount} added and {deletedLineCount} deleted lines
          </span>
        </OpenItemButton>
      </RowHead>
    </RowItem>
  )
})

const NOT_ANALYZED_REASON_WORDS: Readonly<Record<NoSymbolChangesReason, string>> = {
  noGrammar: 'No grammar for this kind of file.',
  tooLarge: 'Too large to read.',
  noneFound: 'No symbol change found.',
}

interface NotAnalyzedFileRowProps {
  file: NotAnalyzedFile | NarrativeFailedFile
  onSelectItem: (itemId: string) => void
}

export function NotAnalyzedFileRow({file, onSelectItem}: NotAnalyzedFileRowProps) {
  return (
    <RowItem>
      <RowHead>
        <OpenItemButton itemId={file.file.itemId} onSelectItem={onSelectItem}>
          <Code>{file.file.path}</Code>
        </OpenItemButton>
      </RowHead>
      <Detail>{'reason' in file ? NOT_ANALYZED_REASON_WORDS[file.reason] : file.message}</Detail>
    </RowItem>
  )
}
