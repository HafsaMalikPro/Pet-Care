import { Module } from '@nestjs/common';
import { AvailabilityService } from '../scheduling/availability.service';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsService } from './appointments.service';

@Module({ controllers: [AppointmentsController], providers: [AppointmentsService, AvailabilityService], exports: [AppointmentsService] })
export class AppointmentsModule {}
