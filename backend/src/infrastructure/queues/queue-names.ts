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

/** Retry with exponential backoff; failed jobs are kept (dead-letter inspection) and alerted on. */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 6,
  backoff: { type: 'exponential' as const, delay: 5_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 5_000 },
  removeOnFail: false,
};
