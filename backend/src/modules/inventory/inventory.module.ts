import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { PharmacyService } from './pharmacy.service';

@Module({ controllers: [InventoryController], providers: [InventoryService, PharmacyService], exports: [InventoryService] })
export class InventoryModule {}
