import { AppointmentsModule } from './appointments/appointments.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { ClinicsModule } from './clinics/clinics.module';
import { ConsultationsModule } from './consultations/consultations.module';
import { ExportsModule } from './exports/exports.module';
import { FilesModule } from './files/files.module';
import { HealthModule } from './health/health.module';
import { AdminModule } from './admin/admin.module';
import { AssistantModule } from './assistant/assistant.module';
import { RecordImportModule } from './record-import/record-import.module';
import { MessagingModule } from './messaging/messaging.module';
import { HouseholdsModule } from './households/households.module';
import { InventoryModule } from './inventory/inventory.module';
import { LaboratoryModule } from './laboratory/laboratory.module';
import { LifestyleModule } from './lifestyle/lifestyle.module';
import { MedicalRecordsModule } from './medical-records/medical-records.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PetsModule } from './pets/pets.module';
import { PrescriptionsModule } from './prescriptions/prescriptions.module';
import { ReportsModule } from './reports/reports.module';
import { ReviewsModule } from './reviews/reviews.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { VaccinationsModule } from './vaccinations/vaccinations.module';

/** HTTP feature modules (one per business domain). */
export const FEATURE_MODULES = [AuthModule, FilesModule, HealthModule, NotificationsModule, PetsModule, MedicalRecordsModule, VaccinationsModule, PrescriptionsModule, LifestyleModule, ClinicsModule, AppointmentsModule, ReportsModule, ConsultationsModule, LaboratoryModule, InventoryModule, BillingModule, SubscriptionsModule, ReviewsModule, HouseholdsModule, ExportsModule, MessagingModule, AssistantModule, RecordImportModule, AdminModule];
