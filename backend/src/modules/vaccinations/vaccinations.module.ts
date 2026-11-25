import { Module } from '@nestjs/common';
import { PetsModule } from '../pets/pets.module';
import { VaccinationsController } from './vaccinations.controller';
import { VaccinationsService } from './vaccinations.service';

@Module({ imports: [PetsModule], controllers: [VaccinationsController], providers: [VaccinationsService], exports: [VaccinationsService] })
export class VaccinationsModule {}
