import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { ClinicDashboardService } from './clinic-dashboard.service';
import { ClinicReportsService } from './clinic-reports.service';

@ApiTags('Reports & dashboards')
@Controller()
class ReportsController {
  constructor(private readonly dashboard: ClinicDashboardService, private readonly reports: ClinicReportsService) {}

  @Get('clinic/dashboard') @ClinicPermissions()
  clinicDashboard(@Clinic() ctx: ClinicContext) { return this.dashboard.dashboard(ctx); }

  @Get('clinic/reports') @ClinicPermissions('clinic:reports.view')
  clinicReport(@Clinic() ctx: ClinicContext, @Query('from') from: string, @Query('to') to: string) {
    if (!from || !to || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw Errors.invalid('INVALID_RANGE', 'from and to are required');
    return this.reports.report(ctx, new Date(from), new Date(to));
  }
}

@Module({ controllers: [ReportsController], providers: [ClinicDashboardService, ClinicReportsService], exports: [ClinicDashboardService] })
export class ReportsModule {}
