import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common'
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard'
import { CurrentUser } from '../common/decorators/current-user.decorator'
import type { AuthenticatedUser } from '../common/types/authenticated-user'
import { CreateRacePreparationDto, UpdateRacePreparationDto } from './race-preparation.dto'
import { RacePreparationService } from './race-preparation.service'

@Controller('race-preparations')
@UseGuards(JwtAuthGuard)
export class RacePreparationController {
  constructor(private readonly service: RacePreparationService) {}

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

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRacePreparationDto
  ) {
    return this.service.update(user.id, id, dto)
  }
}

@Module({ controllers: [RacePreparationController], providers: [RacePreparationService] })
export class RaceKitModule {}
