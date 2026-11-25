import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser } from '../../common/decorators';
import { isValidTimeZone } from '../../common/utils/time';
import { ActivityLogDto, DentalLogDto, FeedingLogDto, FeedingPlanDto, GroomingLogDto, NutritionLogDto, UpdateFeedingPlanDto, WeightLogDto } from './lifestyle.dto';
import { LifestyleService } from './lifestyle.service';

const UUID = new ParseUUIDPipe();
const n = (v?: string) => (v ? Number(v) : undefined);

@ApiTags('Nutrition & lifestyle')
@Controller()
export class LifestyleController {
  constructor(private readonly svc: LifestyleService) {}

  @Get('pets/:petId/weight') weights(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Query('limit') l?: string) { return this.svc.weights(u, p, n(l)); }
  @Post('pets/:petId/weight') addWeight(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: WeightLogDto) { return this.svc.addWeight(u, p, d); }
  @Delete('weight-logs/:id') delWeight(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.removeWeight(u, id); }

  @Get('pets/:petId/activity') activity(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Query('limit') l?: string) { return this.svc.activities(u, p, n(l)); }
  @Get('pets/:petId/activity/summary') activitySummary(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Query('days') days?: string, @Query('timezone') tz?: string) {
    return this.svc.activitySummary(u, p, Math.min(90, Math.max(1, n(days) ?? 14)), tz && isValidTimeZone(tz) ? tz : 'UTC');
  }
  @Post('pets/:petId/activity') addActivity(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: ActivityLogDto) { return this.svc.addActivity(u, p, d); }
  @Delete('activity-logs/:id') delActivity(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.removeActivity(u, id); }

  @Get('pets/:petId/grooming') grooming(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.grooming(u, p); }
  @Post('pets/:petId/grooming') addGrooming(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: GroomingLogDto) { return this.svc.addGrooming(u, p, d); }
  @Delete('grooming-logs/:id') delGrooming(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.removeGrooming(u, id); }
  @Get('pets/:petId/dental') dental(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.dental(u, p); }
  @Post('pets/:petId/dental') addDental(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: DentalLogDto) { return this.svc.addDental(u, p, d); }
  @Delete('dental-logs/:id') delDental(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.removeDental(u, id); }

  @Get('pets/:petId/feeding-plans') plans(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.feedingPlans(u, p); }
  @Post('pets/:petId/feeding-plans') addPlan(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: FeedingPlanDto) { return this.svc.addFeedingPlan(u, p, d); }
  @Patch('feeding-plans/:id') updPlan(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: UpdateFeedingPlanDto) { return this.svc.updateFeedingPlan(u, id, d); }
  @Delete('feeding-plans/:id') delPlan(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.removeFeedingPlan(u, id); }
  @Get('pets/:petId/feeding-logs') feedLogs(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.feedingLogs(u, p); }
  @Post('pets/:petId/feeding-logs') addFeedLog(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: FeedingLogDto) { return this.svc.addFeedingLog(u, p, d); }
  @Get('pets/:petId/nutrition-logs') nutLogs(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.nutritionLogs(u, p); }
  @Post('pets/:petId/nutrition-logs') addNutLog(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: NutritionLogDto) { return this.svc.addNutritionLog(u, p, d); }
}
