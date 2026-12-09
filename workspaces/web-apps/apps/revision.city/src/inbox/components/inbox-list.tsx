import {
  IconBan,
  IconCheckCircle,
  IconCiFailed,
  IconCiWarning,
  IconInProgress,
  type IconProps,
} from '@pierre/icons'
import {Link} from '@tanstack/react-router'
import {type ComponentType, type ReactNode, useMemo} from 'react'

import {css, cx} from 'styled-system/css'

import type {InboxItem, InboxReason, InboxReview, InboxReviewStatus} from '@/inbox/lib/inbox-item'
import {formatRelativeTime} from '@/inbox/lib/relative-time'

export const REASON_LABELS: Record<InboxReason, string> = {
  'review-requested': 'Review requested',
  assigned: 'Assigned to you',
  owned: 'Your repository',
  member: 'Your organization',
  watched: 'Watching',
}

const SKELETON_TITLE_STYLES = ['60%', '48%', '36%', '54%', '42%', '30%'].map((width) => ({width}))

// The full date and time in the language of the visitor, for the tooltip of the relative time.
const fullTimeFormat = new Intl.DateTimeFormat(undefined, {dateStyle: 'long', timeStyle: 'short'})

export const listSurfaceClass = css({
  bg: 'diffs.background',
  rounded: 'diffs.lg',
  borderWidth: '1px',
})

const listClass = css({'& > li + li': {borderTopWidth: '1px', borderColor: 'diffs.border/70'}})

// Line 1 holds the title, and line 2 holds the details. From 640px the end of line 1 holds the
// time, and the end of line 2 holds the review. A review that is wider than the time takes the
// width from the details, not from the title. Below 640px the review is the first of the details,
// and the time is the last.
const rowClass = css({
  display: 'grid',
  gridTemplateColumns: {base: '[minmax(0, 1fr)]', sm: '[minmax(0, 1fr) auto auto]'},
  gridTemplateAreas: {base: '"title" "details"', sm: '"title title time" "details review review"'},
  columnGap: '4',
  rowGap: '1',
  px: '4',
  py: '3',
})

const rowLinkClass = css({
  color: 'diffs.foreground',
  transition: '[background-color 150ms ease]',
  _hover: {bg: 'diffs.accent', _dark: {bg: 'diffs.accent/50'}},
  // Same keyboard focus outline as CHROME_ICON_BUTTON_CLASS.
  _focusVisible: {
    outline: '[2px solid]',
    outlineColor: 'currentColor !important',
    outlineOffset: '[-2px]',
  },
  'li:first-child > &': {roundedTop: '[calc(var(--radius) - 1px)]'},
  'li:last-child > &': {roundedBottom: '[calc(var(--radius) - 1px)]'},
})

const titleLineClass = css({
  gridArea: 'title',
  display: 'flex',
  alignItems: 'baseline',
  gap: '2',
  minW: '0',
})

const titleClass = css({
  minW: '0',
  fontSize: 'md',
  lineHeight: '[1.5rem]',
  fontWeight: 'medium',
  lineClamp: '2',
  overflowWrap: 'anywhere',
})

// A line of details that wraps between details. Each detail starts with a separator, and the
// negative margin moves the separator of the first detail on a line into the clipped edge.
const detailsFlow = css.raw({
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: '4',
  minW: '0',
  overflow: 'hidden',
})

// Below 640px the time joins the details in one flow. From 640px this box has no layout of its
// own, so the details and the time each take their own grid area.
const detailsClass = css(detailsFlow, {
  gridArea: 'details',
  display: {base: 'flex', sm: 'contents'},
  color: 'diffs.muted.foreground',
  fontSize: 'sm',
  lineHeight: '[1.25rem]',
})

const metaClass = css(detailsFlow, {gridArea: 'details', display: {base: 'contents', sm: 'flex'}})

const detailClass = css({ms: '-4', overflowWrap: 'anywhere'})

const separatorClass = css({display: 'inline-block', w: '4', textAlign: 'center'})

const referenceClass = css({fontFamily: 'diffs.mono', fontSize: 'xs', letterSpacing: 'tight'})

const timeDetailClass = css({
  gridArea: 'time',
  justifySelf: 'end',
  whiteSpace: 'nowrap',
  sm: {ms: '0', lineHeight: '[1.5rem]', '& > [aria-hidden]': {display: 'none'}},
})

// From 640px the separator is hidden. The selector names the first child, because the icon after
// the separator is also aria-hidden.
const reviewDetail = css.raw({
  gridArea: 'review',
  justifySelf: 'end',
  whiteSpace: 'nowrap',
  sm: {ms: '0', '& > [aria-hidden]:first-child': {display: 'none'}},
})

const quietReviewClass = css(reviewDetail)

const alertReviewClass = css(reviewDetail, {color: 'diffs.destructive', fontWeight: 'medium'})

const reviewIconClass = css({
  display: 'inline-block',
  w: '3.5',
  h: '3.5',
  me: '1.5',
  verticalAlign: '[-0.125em]',
})

const timeClass = css({fontVariantNumeric: 'tabular-nums'})

const draftBadgeClass = css({
  flexShrink: '0',
  color: 'diffs.muted.foreground',
  rounded: 'full',
  borderWidth: '1px',
  borderColor: '[color-mix(in oklab, currentcolor 20%, transparent)]',
  px: '1.5',
  py: '0.5',
  fontSize: '[10px]',
  lineHeight: 'none',
  letterSpacing: 'wide',
  textTransform: 'uppercase',
})

// The line boxes of the skeleton have the line heights of the title and the details.
const skeletonTitleLineClass = css({
  gridArea: 'title',
  display: 'flex',
  alignItems: 'center',
  h: '[1.5rem]',
})

const skeletonDetailsLineClass = css({
  gridArea: 'details',
  display: 'flex',
  alignItems: 'center',
  h: '[1.25rem]',
})

const skeletonBar = css.raw({
  rounded: 'full',
  bg: 'diffs.muted.foreground/15',
  _motionSafe: {animation: 'pulse'},
})

const skeletonTitleBarClass = css(skeletonBar, {h: '3'})

const skeletonDetailsBarClass = css(skeletonBar, {h: '2.5', w: '[40%]'})

interface InboxListProps {
  items: readonly InboxItem[]
  now: Date
}

export function InboxList({items, now}: InboxListProps) {
  return (
    <ul className={cx(listSurfaceClass, listClass)}>
      {items.map((item) => (
        <li key={`${item.owner}/${item.repo}#${item.number}`}>
          <InboxRow item={item} now={now} />
        </li>
      ))}
    </ul>
  )
}

interface InboxRowProps {
  item: InboxItem
  now: Date
}

function InboxRow({item, now}: InboxRowProps) {
  const details = [
    ...(item.authorLogin === undefined ? [] : [`by ${item.authorLogin}`]),
    ...item.reasons.map((reason) => REASON_LABELS[reason]),
  ]
  const params = useMemo(
    () => ({_splat: `${item.owner}/${item.repo}/pull/${item.number}`}),
    [item.owner, item.repo, item.number],
  )
  return (
    <Link to="/diffs/$" params={params} className={cx(rowClass, rowLinkClass)}>
      <span className={titleLineClass}>
        <span className={titleClass}>{item.title}</span>
        {item.draft ? <span className={draftBadgeClass}>Draft</span> : null}
      </span>
      <span className={detailsClass}>
        {item.latestReview === undefined ? null : (
          <ReviewStatus review={item.latestReview} now={now} />
        )}
        <span className={metaClass}>
          <Detail className={referenceClass}>
            {item.owner}/{item.repo}#{item.number}
          </Detail>
          {details.map((detail) => (
            <Detail key={detail}>{detail}</Detail>
          ))}
        </span>
        <UpdateTime time={item.updatedAt} now={now} />
      </span>
    </Link>
  )
}

interface DetailProps {
  className?: string
  title?: string
  children: ReactNode
}

function Detail({className, title, children}: DetailProps) {
  return (
    <span className={cx(detailClass, className)} title={title}>
      <span aria-hidden="true" className={separatorClass}>
        ·
      </span>
      {children}
    </span>
  )
}

interface UpdateTimeProps {
  time: Date | undefined
  now: Date
}

function UpdateTime({time, now}: UpdateTimeProps) {
  const text = formatRelativeTime({time, now})
  if (time === undefined || text === undefined) {
    return null
  }
  return (
    <Detail className={timeDetailClass}>
      <time className={timeClass} dateTime={time.toISOString()} title={fullTimeFormat.format(time)}>
        {text}
      </time>
    </Detail>
  )
}

interface ReviewStatusProps {
  review: InboxReview
  now: Date
}

function ReviewStatus({review, now}: ReviewStatusProps) {
  const {Icon, words, isPersonNeeded} = describeReview(review)
  return (
    <Detail
      className={isPersonNeeded ? alertReviewClass : quietReviewClass}
      title={describeReviewTooltip({review, now})}
    >
      <Icon aria-hidden className={reviewIconClass} />
      {words}
    </Detail>
  )
}

interface ReviewDescription {
  Icon: ComponentType<IconProps>
  words: string
  isPersonNeeded: boolean
}

type FailedReviewStatus = Extract<InboxReviewStatus, 'failed' | 'failed-resolvable'>

const REVIEW_DESCRIPTIONS: Record<
  Exclude<InboxReviewStatus, FailedReviewStatus>,
  ReviewDescription
> = {
  'in-progress': {Icon: IconInProgress, words: 'Review running', isPersonNeeded: false},
  passed: {Icon: IconCheckCircle, words: 'Review passed', isPersonNeeded: false},
  resolved: {Icon: IconCheckCircle, words: 'Findings resolved', isPersonNeeded: false},
  dismissed: {Icon: IconBan, words: 'Findings dismissed', isPersonNeeded: false},
}

function describeReview({status, reportedFindingCount}: InboxReview): ReviewDescription {
  if (status === 'failed' || status === 'failed-resolvable') {
    return describeFailedReview(reportedFindingCount)
  }
  return REVIEW_DESCRIPTIONS[status]
}

// A failed review that reported no finding failed for another reason: it did not finish.
function describeFailedReview(reportedFindingCount: number): ReviewDescription {
  if (reportedFindingCount === 0) {
    return {Icon: IconCiWarning, words: 'Review did not finish', isPersonNeeded: true}
  }
  const words = reportedFindingCount === 1 ? '1 finding' : `${reportedFindingCount} findings`
  return {Icon: IconCiFailed, words, isPersonNeeded: true}
}

interface DescribeReviewTooltipParams {
  review: InboxReview
  now: Date
}

function describeReviewTooltip({
  review: {startedAt, finishedAt, highestReportedSeverity},
  now,
}: DescribeReviewTooltipParams): string | undefined {
  const relativeTime = formatRelativeTime({time: finishedAt ?? startedAt, now})
  if (relativeTime === undefined) {
    return undefined
  }
  const time = finishedAt === undefined ? `Started ${relativeTime}` : `Finished ${relativeTime}`
  return highestReportedSeverity === undefined
    ? time
    : `${time}\nHighest severity: ${highestReportedSeverity}`
}

// Rows of the same height as an inbox row with a one-line title, so that the page does not move
// when the list arrives.
export function InboxSkeleton() {
  return (
    <ul aria-hidden="true" className={cx(listSurfaceClass, listClass)}>
      {SKELETON_TITLE_STYLES.map((style) => (
        <li key={style.width} className={rowClass}>
          <span className={skeletonTitleLineClass}>
            <span className={skeletonTitleBarClass} style={style} />
          </span>
          <span className={skeletonDetailsLineClass}>
            <span className={skeletonDetailsBarClass} />
          </span>
        </li>
      ))}
    </ul>
  )
}
