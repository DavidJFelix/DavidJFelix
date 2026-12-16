import {css, cx} from 'styled-system/css'

const LINE_COUNTS_CLASS = css({
  display: 'inline-flex',
  gap: '1.5',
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

interface LineCountsProps {
  addedLineCount: number
  className?: string
  deletedLineCount: number
}

export function LineCounts({addedLineCount, className, deletedLineCount}: LineCountsProps) {
  return (
    <>
      <span aria-hidden="true" className={cx(LINE_COUNTS_CLASS, className)}>
        {addedLineCount === 0 ? null : <span className={ADDED_COUNT_CLASS}>+{addedLineCount}</span>}
        {deletedLineCount === 0 ? null : (
          <span className={DELETED_COUNT_CLASS}>−{deletedLineCount}</span>
        )}
      </span>{' '}
      <span className={SCREEN_READER_ONLY_CLASS}>
        {addedLineCount} added and {deletedLineCount} deleted lines
      </span>
    </>
  )
}
