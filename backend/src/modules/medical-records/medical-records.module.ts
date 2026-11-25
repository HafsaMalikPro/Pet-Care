import { Module } from '@nestjs/common';
import { DocumentProcessingService } from '../medical-documents/document-processing.service';
import { DocumentsController } from '../medical-documents/documents.controller';
import { DocumentsService } from '../medical-documents/documents.service';
import { MedicalRecordsController } from './medical-records.controller';
import { MedicalRecordsService } from './medical-records.service';

@Module({
  controllers: [MedicalRecordsController, DocumentsController],
  providers: [MedicalRecordsService, DocumentsService, DocumentProcessingService],
  exports: [DocumentsService, DocumentProcessingService, MedicalRecordsService],
})
export class MedicalRecordsModule {}
