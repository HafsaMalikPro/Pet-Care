import { Badge } from './badge';
import { titleCase } from '@/lib/utils';

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'accent';

/** One consistent, accessible label + color for every status enum (no ambiguous statuses, Part 3.2). */
const MAP: Record<string, [string, Tone]> = {
  // appointments
  DRAFT: ['Reserving', 'neutral'], PENDING: ['Awaiting clinic confirmation', 'warning'], CONFIRMED: ['Confirmed', 'success'],
  CHECKED_IN: ['Checked in', 'info'], IN_PROGRESS: ['In consultation', 'primary'], COMPLETED: ['Completed', 'neutral'],
  CANCELLED_BY_OWNER: ['Cancelled by owner', 'danger'], CANCELLED_BY_CLINIC: ['Cancelled by clinic', 'danger'],
  RESCHEDULE_REQUESTED: ['Reschedule requested', 'accent'], NO_SHOW: ['Missed (no-show)', 'danger'],
  // lab
  REQUESTED: ['Requested', 'warning'], SCHEDULED: ['Scheduled', 'info'], SAMPLE_COLLECTED: ['Sample collected', 'info'], PROCESSING: ['Processing', 'primary'],
  RESULT_READY: ['Result ready', 'success'], REVIEWED: ['Reviewed by vet', 'success'], CANCELLED: ['Cancelled', 'danger'],
  // verification
  UNDER_REVIEW: ['Under review', 'info'], VERIFIED: ['Verified', 'success'], REJECTED: ['Rejected', 'danger'], SUSPENDED: ['Suspended', 'danger'],
  OWNER_REPORTED: ['Owner-entered', 'neutral'], AMENDED: ['Amended', 'accent'],
  // prescriptions
  ACTIVE: ['Active', 'success'], DISCONTINUED: ['Discontinued', 'danger'],
  // invoices & payments
  ISSUED: ['Issued', 'warning'], PARTIALLY_PAID: ['Partially paid', 'accent'], PAID: ['Paid', 'success'], VOID: ['Void', 'neutral'], REFUNDED: ['Refunded', 'neutral'],
  SUCCEEDED: ['Succeeded', 'success'], FAILED: ['Failed', 'danger'], PARTIALLY_REFUNDED: ['Partially refunded', 'accent'],
  // misc
  GIVEN: ['Given', 'success'], MISSED: ['Missed', 'danger'], SKIPPED: ['Skipped', 'neutral'], ARCHIVED: ['Archived', 'neutral'], DECEASED: ['In memory', 'neutral'],
  AVAILABLE: ['Available', 'success'], PENDING_UPLOAD: ['Uploading', 'neutral'], OPEN: ['Open', 'warning'], RESOLVED: ['Resolved', 'success'], CLOSED: ['Closed', 'neutral'],
  PUBLISHED: ['Published', 'success'], HIDDEN: ['Hidden', 'neutral'], REMOVED: ['Removed', 'danger'], PENDING_MODERATION: ['In moderation', 'warning'],
  TRIALING: ['Trial', 'info'], PAST_DUE: ['Past due', 'danger'], EXPIRED: ['Expired', 'neutral'], INVITED: ['Invited', 'warning'], DISABLED: ['Disabled', 'neutral'],
  DISPENSED: ['Dispensed', 'success'], QUEUED: ['Queued', 'neutral'], READY: ['Ready', 'success'], SENT: ['Sent', 'success'],
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const [label, tone] = MAP[status] ?? [titleCase(status), 'neutral' as Tone];
  return <Badge tone={tone} className={className}>{label}</Badge>;
}
