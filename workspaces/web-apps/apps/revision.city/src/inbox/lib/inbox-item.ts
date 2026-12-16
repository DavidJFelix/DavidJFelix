import type {Severity} from '@/reviews/lib/findings'

// Why a pull request is in the inbox of the signed-in visitor, most direct reason first.
export const INBOX_REASONS = ['review-requested', 'assigned', 'owned', 'member', 'watched'] as const

export type InboxReason = (typeof INBOX_REASONS)[number]

export const INBOX_REVIEW_STATUSES = [
  'in-progress',
  'passed',
  'failed',
  'failed-resolvable',
  'resolved',
  'dismissed',
] as const

export type InboxReviewStatus = (typeof INBOX_REVIEW_STATUSES)[number]

// The latest Revision City review of a pull request.
export interface InboxReview {
  status: InboxReviewStatus
  reportedFindingCount: number
  highestReportedSeverity?: Severity
  startedAt: Date
  finishedAt?: Date
}

// One open pull request in the inbox.
export interface InboxItem {
  owner: string
  repo: string
  number: number
  title: string
  authorLogin?: string
  updatedAt?: Date
  draft: boolean
  assigneeLogins: string[]
  requestedReviewerLogins: string[]
  requestedTeamCombinedSlugs: string[]
  // At least one reason, in the order of INBOX_REASONS.
  reasons: InboxReason[]
  latestReview?: InboxReview
}
