import { Module } from '@nestjs/common';
import { SpeciesController } from '../species/species.controller';
import { PetSummaryService } from './pet-summary.service';
import { PetsController } from './pets.controller';
import { PetsService } from './pets.service';
import { TimelineService } from './timeline.service';

@Module({ controllers: [PetsController, SpeciesController], providers: [PetsService, TimelineService, PetSummaryService], exports: [PetsService, TimelineService, PetSummaryService] })
export class PetsModule {}
