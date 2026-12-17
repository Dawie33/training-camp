import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard'
import { CurrentUser } from '../common/decorators/current-user.decorator'
import type { AuthenticatedUser } from '../common/types/authenticated-user'
import { ScheduledActivitiesModule } from '../scheduled-activities/scheduled-activities.module'
import { UserContextModule } from '../user-context/user-context.module'
import { RaceCycleService } from './race-cycle.service'
import {
  AttachRaceSessionDto,
  CreateRacePreparationDto,
  CreateRaceSessionDto,
  RaceReviewDto,
  RaceStrategyDto,
  RecordRaceSessionDto,
  UpdateRacePreparationDto,
} from './race-preparation.dto'
import { RacePreparationService } from './race-preparation.service'
import { RaceSessionService } from './race-session.service'

@Controller('race-preparations')
@UseGuards(JwtAuthGuard)
export class RacePreparationController {
  constructor(
    private readonly service: RacePreparationService,
    private readonly sessions: RaceSessionService,
    private readonly cycles: RaceCycleService
  ) {}

  @Patch(':id/strategy')
  saveStrategy(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RaceStrategyDto) {
    return this.service.saveStrategy(user.id, id, dto)
  }

  @Patch(':id/review')
  saveReview(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RaceReviewDto) {
    return this.service.saveReview(user.id, id, dto)
  }

  @Post(':id/cycle/preview')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  previewCycle(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.cycles.generate(user.id, id, input)
  }

  @Post(':id/cycle/publish')
  publishCycle(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.cycles.publish(user.id, id, input)
  }

  @Delete(':id/cycle')
  deleteCycle(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.cycles.remove(user.id, id)
  }

  @Get(':id/sessions')
  listSessions(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.list(user.id, id)
  }

  @Get(':id/sessions/:linkId/program')
  getSessionProgram(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string
  ) {
    return this.sessions.getProgram(user.id, id, linkId)
  }

  @Patch(':id/sessions/:linkId/result')
  recordSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @Body() dto: RecordRaceSessionDto
  ) {
    return this.sessions.record(user.id, id, linkId, dto)
  }

  @Post(':id/sessions/attach')
  attachSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachRaceSessionDto
  ) {
    return this.sessions.attach(user.id, id, dto)
  }

  @Post(':id/sessions')
  createSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRaceSessionDto
  ) {
    return this.sessions.create(user.id, id, dto)
  }

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.service.findAll(user.id)
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(user.id, id)
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateRacePreparationDto) {
    return this.service.create(user.id, dto)
  }

  @Delete(':id')
  deletePreparation(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(user.id, id)
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRacePreparationDto
  ) {
    return this.service.update(user.id, id, dto)
  }
}

@Module({
  imports: [ScheduledActivitiesModule, UserContextModule],
  controllers: [RacePreparationController],
  providers: [RacePreparationService, RaceSessionService, RaceCycleService],
})
export class RaceKitModule {}
