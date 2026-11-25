/** BullMQ queues (Part 28). */
export const QUEUES = {
  domainEvents: 'domain-events',
  appointmentReminders: 'appointment-reminders',
  vaccinationReminders: 'vaccination-reminders',
  medicationReminders: 'medication-reminders',
  followUpReminders: 'follow-up-reminders',
  careReminders: 'care-reminders',
  email: 'email',
  sms: 'sms',
  pdf: 'pdf-generation',
  exports: 'medical-report-exports',
  documents: 'document-processing',
  maintenance: 'maintenance',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
export const ALL_QUEUES = Object.values(QUEUES);

/**
 * Retry with exponential backoff. Failed jobs are the dead-letter set: kept for inspection (admin queue view,
 * `GET /admin/queues`) but **bounded**, because Redis must run with `noeviction` for BullMQ and unbounded failures
 * would eventually make Redis refuse all writes (SEC-10 / PERF-06). The durable record of a failed delivery lives
 * in PostgreSQL (notification_deliveries, outbound_emails), not in Redis.
 */
export const FAILED_JOB_RETENTION = { age: 30 * 24 * 3600, count: 10_000 };
export const DEFAULT_JOB_OPTIONS = {
  attempts: 6,
  backoff: { type: 'exponential' as const, delay: 5_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 5_000 },
  removeOnFail: FAILED_JOB_RETENTION,
};

/**
 * Per-queue worker concurrency (PERF-09), overridable with WORKER_CONCURRENCY_<QUEUE> (e.g. WORKER_CONCURRENCY_EMAIL=10).
 * Document processing and exports are memory-heavy, so they stay low; maintenance stays serial.
 */
const DEFAULT_CONCURRENCY: Record<QueueName, number> = {
  'domain-events': 5, 'appointment-reminders': 5, 'vaccination-reminders': 5, 'medication-reminders': 5, 'follow-up-reminders': 5,
  'care-reminders': 5, email: 5, sms: 5, 'pdf-generation': 1, 'medical-report-exports': 1, 'document-processing': 2, maintenance: 1,
};
export function workerConcurrency(queue: QueueName): number {
  const raw = Number(process.env[`WORKER_CONCURRENCY_${queue.toUpperCase().replace(/-/g, '_')}`]);
  return Number.isInteger(raw) && raw > 0 && raw <= 50 ? raw : DEFAULT_CONCURRENCY[queue];
}
