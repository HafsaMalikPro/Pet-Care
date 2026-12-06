import { Module } from '@nestjs/common';
import { DrugInteractionsController } from './drug-interactions.controller';
import { DrugInteractionsService } from './drug-interactions.service';
import { PrescriptionsController } from './prescriptions.controller';
import { PrescriptionsService } from './prescriptions.service';

@Module({ controllers: [PrescriptionsController, DrugInteractionsController], providers: [PrescriptionsService, DrugInteractionsService], exports: [PrescriptionsService, DrugInteractionsService] })
export class PrescriptionsModule {}
