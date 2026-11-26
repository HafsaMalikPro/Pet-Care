import { Global, Module } from '@nestjs/common';
import { UploadVerifier } from './upload-verifier';
import { MalwareScannerService } from './malware-scanner.service';
import { StorageService } from './storage.service';

@Global()
@Module({ providers: [StorageService, MalwareScannerService, UploadVerifier], exports: [StorageService, MalwareScannerService, UploadVerifier] })
export class StorageModule {}
