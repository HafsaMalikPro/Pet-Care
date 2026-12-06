import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { CoreModule } from './core.module';
import { loggerOptions } from './infrastructure/monitoring/logger';
import { LifestyleModule } from './modules/lifestyle/lifestyle.module';
import { MedicalRecordsModule } from './modules/medical-records/medical-records.module';
import { PrescriptionsModule } from './modules/prescriptions/prescriptions.module';
import { MessageAttachmentsService } from './modules/messaging/message-attachments.service';
import { DocumentWorker } from './workers/document.worker';
import { DomainEventHandlers } from './workers/domain-events';
import { DeliveryService, EmailWorker, SmsWorker } from './workers/notification.worker';
import { AppointmentReminderWorker, CareReminderWorker, FollowUpReminderWorker, MedicationReminderWorker, ReminderDelivery, ReminderDispatcher, VaccinationReminderWorker } from './workers/reminder.worker';
import { DomainEventsWorker, MaintenanceWorker } from './workers/scheduler.service';
import { WORKER_EXTENSIONS } from './workers/extensions';
import { WorkerHeartbeat } from './workers/heartbeat.service';

/** Background worker process (BullMQ processors + repeatable jobs). */
@Module({
  imports: [CoreModule, LoggerModule.forRoot(loggerOptions()), PrescriptionsModule, LifestyleModule, MedicalRecordsModule, ...WORKER_EXTENSIONS.imports],
  providers: [
    ReminderDelivery, ReminderDispatcher, AppointmentReminderWorker, VaccinationReminderWorker, MedicationReminderWorker, FollowUpReminderWorker, CareReminderWorker,
    DeliveryService, EmailWorker, SmsWorker, DocumentWorker, MessageAttachmentsService, DomainEventHandlers, DomainEventsWorker, MaintenanceWorker, WorkerHeartbeat,
    ...WORKER_EXTENSIONS.providers,
  ],
})
export class WorkerModule {}
