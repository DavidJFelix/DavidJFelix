import {memo, useCallback} from 'react'

import {css} from 'styled-system/css'
import type {
  CrossFileMoveEntry,
  CrossFileMoveReason,
  PublicSurfaceCrossFileMoveRow,
} from '@/semantic-diff/lib/semantic-diff-page'
import {CHANGE_STYLES, KIND_LABELS} from '@/symbols/lib/change-presentation'
import {
  ChangeBadge,
  DECLARATION_CLASS,
  Detail,
  EffectBadge,
  FromTo,
  KIND_CLASS,
  OpenSymbolButton,
  RowHead,
  RowItem,
  type RowNavigation,
} from './semantic-diff-rows'

const PATH_CLASS = css({fontFamily: 'diffs.mono', fontSize: 'xs', overflowWrap: 'anywhere'})

const SCREEN_READER_ONLY_CLASS = css({srOnly: true})

// Positioned, so it stays above the row button, which covers the whole row.
const OLD_PATH_BUTTON_CLASS = css({
  position: 'relative',
  cursor: 'pointer',
  rounded: 'sm',
  fontFamily: 'diffs.mono',
  fontSize: 'xs',
  textAlign: 'start',
  overflowWrap: 'anywhere',
  textDecoration: 'underline',
  textUnderlineOffset: '[0.2em]',
  outline: 'none',
  _hover: {color: 'diffs.foreground'},
  _focusVisible: {boxShadow: '[0 0 0 2px var(--ring)]'},
})

const EFFECT_SENTENCES: Readonly<Record<CrossFileMoveReason, string>> = {
  movedToOtherFile:
    'Code that imports it from the old file must change, unless that file still exports it.',
  movedAndNowExported: 'It is now exported. No other file could name it before.',
}

interface CrossFileMoveRowProps extends RowNavigation {
  row: CrossFileMoveEntry | PublicSurfaceCrossFileMoveRow
}

export const CrossFileMoveRow = memo(function CrossFileMoveRow({
  onSelectItem,
  onSelectSymbol,
  row,
}: CrossFileMoveRowProps) {
  const {deleted, added} = row
  const isRenamed = deleted.change.qualifiedName !== added.change.qualifiedName
  const handleOldPathClick = useCallback(() => {
    const lineNumber = deleted.change.oldRange?.startLine
    if (lineNumber === undefined) {
      onSelectItem(deleted.file.itemId)
      return
    }
    onSelectSymbol({itemId: deleted.file.itemId, lineNumber, side: 'deletions'})
  }, [deleted, onSelectItem, onSelectSymbol])
  return (
    <RowItem>
      <RowHead>
        {'effect' in row ? (
          <EffectBadge effect={row.effect} />
        ) : (
          <ChangeBadge label={CHANGE_STYLES.moved.label} />
        )}
        <OpenSymbolButton
          change={added.change}
          itemId={added.file.itemId}
          onSelectItem={onSelectItem}
          onSelectSymbol={onSelectSymbol}
        >
          <FromTo
            from={isRenamed ? deleted.change.qualifiedName : undefined}
            to={added.change.qualifiedName}
          />{' '}
          <span className={KIND_CLASS}>{KIND_LABELS[added.change.kind]}</span>
        </OpenSymbolButton>
      </RowHead>
      <Detail>
        From{' '}
        <button type="button" className={OLD_PATH_BUTTON_CLASS} onClick={handleOldPathClick}>
          <span className={SCREEN_READER_ONLY_CLASS}>{deleted.change.qualifiedName} in</span>{' '}
          {deleted.file.path}
        </button>{' '}
        to <span className={PATH_CLASS}>{added.file.path}</span>
      </Detail>
      <Detail>
        {'reason' in row ? `${EFFECT_SENTENCES[row.reason]} ` : null}
        {isRenamed
          ? 'Nothing in it changed apart from the name, white space and comments.'
          : 'Nothing in it changed apart from white space and comments.'}
      </Detail>
      {added.change.newDeclaration === undefined ? null : (
        <pre className={DECLARATION_CLASS}>{added.change.newDeclaration}</pre>
      )}
    </RowItem>
  )
})
