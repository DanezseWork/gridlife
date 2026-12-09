import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/types/auth-user';
import {
  CompleteStudySessionDto,
  CreateCardDto,
  CreateDeckDto,
  CreateStudyPhaseDto,
  CreateStudyPlanDto,
  CreateStudySessionDto,
  ImportCardsDto,
  ReviewCardDto,
  UpdateCardDto,
  UpdateDeckDto,
  UpdateStudyPhaseDto,
  UpdateStudyPlanDto,
  UpdateStudySessionDto,
} from './dto/study.dto';
import { StudyService } from './study.service';

@ApiTags('study')
@ApiBearerAuth()
@Controller('study')
export class StudyController {
  constructor(private readonly studyService: StudyService) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Study overview: progression, plans, phases, and decks',
  })
  getOverview(@CurrentUser() user: AuthUser) {
    return this.studyService.getOverview(user.id);
  }

  @Post('plans')
  @ApiOperation({ summary: 'Create a study plan' })
  createPlan(@CurrentUser() user: AuthUser, @Body() dto: CreateStudyPlanDto) {
    return this.studyService.createPlan(user.id, dto);
  }

  @Patch('plans/:id')
  @ApiOperation({ summary: 'Update or archive a study plan' })
  updatePlan(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStudyPlanDto,
  ) {
    return this.studyService.updatePlan(user.id, id, dto);
  }

  @Post('plans/:id/phases')
  @ApiOperation({ summary: 'Add a phase to a study plan' })
  createPhase(
    @CurrentUser() user: AuthUser,
    @Param('id') planId: string,
    @Body() dto: CreateStudyPhaseDto,
  ) {
    return this.studyService.createPhase(user.id, planId, dto);
  }

  @Patch('phases/:id')
  @ApiOperation({ summary: 'Update a study phase' })
  updatePhase(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStudyPhaseDto,
  ) {
    return this.studyService.updatePhase(user.id, id, dto);
  }

  @Delete('phases/:id')
  @ApiOperation({ summary: 'Delete a study phase' })
  deletePhase(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.deletePhase(user.id, id);
  }

  @Post('phases/:id/pass-checkpoint')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a phase boss checkpoint as passed' })
  passCheckpoint(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.passCheckpoint(user.id, id);
  }

  @Post('phases/:id/sessions')
  @ApiOperation({ summary: 'Add a session to a phase ladder' })
  createSession(
    @CurrentUser() user: AuthUser,
    @Param('id') phaseId: string,
    @Body() dto: CreateStudySessionDto,
  ) {
    return this.studyService.createSession(user.id, phaseId, dto);
  }

  @Patch('sessions/:id')
  @ApiOperation({ summary: 'Update a study session' })
  updateSession(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStudySessionDto,
  ) {
    return this.studyService.updateSession(user.id, id, dto);
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Delete a study session' })
  deleteSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.deleteSession(user.id, id);
  }

  @Post('sessions/:id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a study session done (with optional notes)' })
  completeSession(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CompleteStudySessionDto,
  ) {
    return this.studyService.completeSession(user.id, id, dto);
  }

  @Get('decks')
  @ApiOperation({ summary: 'List flashcard decks with due and new counts' })
  getDecks(@CurrentUser() user: AuthUser) {
    return this.studyService.getDecks(user.id);
  }

  @Post('decks')
  @ApiOperation({ summary: 'Create a flashcard deck' })
  createDeck(@CurrentUser() user: AuthUser, @Body() dto: CreateDeckDto) {
    return this.studyService.createDeck(user.id, dto);
  }

  @Patch('decks/:id')
  @ApiOperation({ summary: 'Update a flashcard deck' })
  updateDeck(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateDeckDto,
  ) {
    return this.studyService.updateDeck(user.id, id, dto);
  }

  @Delete('decks/:id')
  @ApiOperation({ summary: 'Delete a flashcard deck' })
  deleteDeck(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.deleteDeck(user.id, id);
  }

  @Get('review-queue')
  @ApiOperation({
    summary: 'Ordered FSRS review queue (reviews first, then new cards)',
  })
  getReviewQueue(
    @CurrentUser() user: AuthUser,
    @Query('deckId') deckId?: string,
    @Query('planId') planId?: string,
  ) {
    return this.studyService.getReviewQueue(user.id, { deckId, planId });
  }

  @Post('cards/:id/review')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rate a card with FSRS (1=Again, 2=Hard, 3=Good, 4=Easy)',
  })
  reviewCard(
    @CurrentUser() user: AuthUser,
    @Param('id') cardId: string,
    @Body() dto: ReviewCardDto,
  ) {
    return this.studyService.reviewCard(user.id, cardId, dto.rating);
  }

  @Get('decks/:id/cards')
  @ApiOperation({ summary: 'Search and filter cards in a deck' })
  getDeckCards(
    @CurrentUser() user: AuthUser,
    @Param('id') deckId: string,
    @Query('q') q?: string,
    @Query('filter') filter?: string,
  ) {
    return this.studyService.getDeckCards(user.id, deckId, { q, filter });
  }

  @Post('decks/:id/cards')
  @ApiOperation({ summary: 'Add a card to a deck' })
  createCard(
    @CurrentUser() user: AuthUser,
    @Param('id') deckId: string,
    @Body() dto: CreateCardDto,
  ) {
    return this.studyService.createCard(user.id, deckId, dto);
  }

  @Patch('cards/:id')
  @ApiOperation({ summary: 'Edit or suspend/unsuspend a card' })
  updateCard(
    @CurrentUser() user: AuthUser,
    @Param('id') cardId: string,
    @Body() dto: UpdateCardDto,
  ) {
    return this.studyService.updateCard(user.id, cardId, dto);
  }

  @Delete('cards/:id')
  @ApiOperation({ summary: 'Delete a card' })
  deleteCard(@CurrentUser() user: AuthUser, @Param('id') cardId: string) {
    return this.studyService.deleteCard(user.id, cardId);
  }

  @Post('decks/:id/import')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Import Anki plain-text (.txt) or CSV cards into a deck',
  })
  importCards(
    @CurrentUser() user: AuthUser,
    @Param('id') deckId: string,
    @Body() dto: ImportCardsDto,
  ) {
    return this.studyService.importCards(user.id, deckId, dto);
  }

  @Get('decks/:id/export')
  @ApiOperation({
    summary: 'Export deck cards as Anki plain-text (.txt) or CSV',
  })
  exportCards(
    @CurrentUser() user: AuthUser,
    @Param('id') deckId: string,
    @Query('format') format?: string,
  ) {
    const resolvedFormat = format === 'csv' ? 'csv' : 'txt';
    return this.studyService.exportCards(user.id, deckId, resolvedFormat);
  }
}
