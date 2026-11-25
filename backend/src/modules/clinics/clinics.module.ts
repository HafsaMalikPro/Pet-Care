import { Module } from '@nestjs/common';
import { MedicalRecordsModule } from '../medical-records/medical-records.module';
import { AvailabilityService } from '../scheduling/availability.service';
import { ClinicAdminService } from './clinic-admin.service';
import { ClinicDirectoryService } from './clinic-directory.service';
import { ClinicVerificationController } from './clinic-verification.controller';
import { ClinicManagementController, ClinicsPublicController } from './clinics.controller';

@Module({
  imports: [MedicalRecordsModule],
  controllers: [ClinicsPublicController, ClinicManagementController, ClinicVerificationController],
  providers: [ClinicDirectoryService, ClinicAdminService, AvailabilityService],
  exports: [AvailabilityService, ClinicDirectoryService],
})
export class ClinicsModule {}
