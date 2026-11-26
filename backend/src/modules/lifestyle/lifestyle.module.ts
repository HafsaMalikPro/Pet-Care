import { Module } from '@nestjs/common';
import { LifestyleController } from './lifestyle.controller';
import { LifestyleService } from './lifestyle.service';
import { PreventiveController } from './preventive.controller';
import { PreventiveService } from './preventive.service';

@Module({ controllers: [LifestyleController, PreventiveController], providers: [LifestyleService, PreventiveService], exports: [LifestyleService, PreventiveService] })
export class LifestyleModule {}
