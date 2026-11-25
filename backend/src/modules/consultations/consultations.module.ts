import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { ClinicPatientsController } from '../clinic-patients/clinic-patients.controller';
import { ClinicPatientsService } from '../clinic-patients/clinic-patients.service';
import { PetsModule } from '../pets/pets.module';
import { ConsultationsController } from './consultations.controller';
import { ConsultationsService } from './consultations.service';

@Module({ imports: [AppointmentsModule, PetsModule], controllers: [ConsultationsController, ClinicPatientsController], providers: [ConsultationsService, ClinicPatientsService] })
export class ConsultationsModule {}
