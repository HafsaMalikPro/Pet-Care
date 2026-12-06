import type { Provider } from '@nestjs/common';
import { AppointmentEventHandlers } from '../modules/appointments/appointment-events';
import { BillingEventHandlers } from '../modules/billing/billing-events';
import { BillingModule } from '../modules/billing/billing.module';
import { SubscriptionsModule } from '../modules/subscriptions/subscriptions.module';
import { AssistantModule } from '../modules/assistant/assistant.module';
import { ExportsModule } from '../modules/exports/exports.module';
import { RecordImportModule } from '../modules/record-import/record-import.module';
import { ReportWorker } from './report.worker';
import { LabEventHandlers } from '../modules/laboratory/lab-events';

/** Domain-event handlers and processors contributed by feature modules. */
export const WORKER_EXTENSIONS: { imports: (typeof BillingModule | typeof SubscriptionsModule | typeof ExportsModule | typeof AssistantModule | typeof RecordImportModule)[]; providers: Provider[] } = {
  imports: [BillingModule, SubscriptionsModule, ExportsModule, AssistantModule, RecordImportModule],
  providers: [AppointmentEventHandlers, LabEventHandlers, BillingEventHandlers, ReportWorker],
};
