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
  AddSessionCardsDto,
  CompleteStudySessionDto,
  CreateCardDto,
  CreateDeckDto,
  CreateFixSessionDto,
  CreateStudyMaterialDto,
  CreateStudyPhaseDto,
  CreateStudyPlanDto,
  CreateStudySessionDto,
  FinishStudyAttemptDto,
  ImportCardsDto,
  ImportSessionContentDto,
  ImportStudyPackDto,
  ReviewCardDto,
  UpdateCardDto,
  UpdateDeckDto,
  UpdateStudyAttemptDto,
  UpdateStudyMaterialDto,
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

  @Post('plans/import-pack')
  @ApiOperation({
    summary:
      'Import a whole study plan pack (plan, phases, sessions, materials, cards)',
  })
  importPlanPack(
    @CurrentUser() user: AuthUser,
    @Body() dto: ImportStudyPackDto,
  ) {
    return this.studyService.importPlanPack(user.id, dto.pack);
  }

  @Get('plans/:id/export-pack')
  @ApiOperation({
    summary: 'Export a whole study plan pack as portable JSON',
  })
  exportPlanPack(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.exportPlanPack(user.id, id);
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

  @Post('phases/:id/fix-session')
  @ApiOperation({
    summary: 'Append a rebuild fix session prefilled with weak skills',
  })
  createFixSession(
    @CurrentUser() user: AuthUser,
    @Param('id') phaseId: string,
    @Body() dto: CreateFixSessionDto,
  ) {
    return this.studyService.createFixSession(user.id, phaseId, dto);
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

  @Get('sessions/:id')
  @ApiOperation({
    summary:
      'Get a study session with structured content, materials, and attempts',
  })
  getSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.getSessionDetail(user.id, id);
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

  @Post('sessions/:id/import-content')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Validate and replace or merge structured v1 session content',
  })
  importSessionContent(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ImportSessionContentDto,
  ) {
    return this.studyService.importSessionContent(user.id, id, dto);
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Delete a study session' })
  deleteSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.deleteSession(user.id, id);
  }

  @Post('sessions/:id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Quick-complete a study session (creates a minimal finished attempt)',
  })
  completeSession(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CompleteStudySessionDto,
  ) {
    return this.studyService.completeSession(user.id, id, dto);
  }

  @Post('sessions/:id/attempts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Start or resume the single in-progress attempt for a session',
  })
  startOrResumeAttempt(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
  ) {
    return this.studyService.startOrResumeAttempt(user.id, sessionId);
  }

  @Post('sessions/:id/cards')
  @ApiOperation({
    summary:
      'Add quick cards or cardSeeds to the plan deck tagged with s:<id8> and skills',
  })
  addSessionCards(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
    @Body() dto: AddSessionCardsDto,
  ) {
    return this.studyService.addSessionCards(user.id, sessionId, dto);
  }

  @Patch('attempts/:id')
  @ApiOperation({ summary: 'Save runner step/stage progress on an attempt' })
  updateAttempt(
    @CurrentUser() user: AuthUser,
    @Param('id') attemptId: string,
    @Body() dto: UpdateStudyAttemptDto,
  ) {
    return this.studyService.updateAttempt(user.id, attemptId, dto);
  }

  @Post('attempts/:id/finish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Finish a study session attempt, trigger habit hooks, and compute XP',
  })
  finishAttempt(
    @CurrentUser() user: AuthUser,
    @Param('id') attemptId: string,
    @Body() dto: FinishStudyAttemptDto,
  ) {
    return this.studyService.finishAttempt(user.id, attemptId, dto);
  }

  @Post('attempts/:id/abandon')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Abandon an in-progress attempt' })
  abandonAttempt(
    @CurrentUser() user: AuthUser,
    @Param('id') attemptId: string,
  ) {
    return this.studyService.abandonAttempt(user.id, attemptId);
  }

  @Get('materials')
  @ApiOperation({
    summary: 'List study materials library with search and session usage',
  })
  getMaterials(
    @CurrentUser() user: AuthUser,
    @Query('q') q?: string,
    @Query('kind') kind?: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.studyService.getMaterials(user.id, {
      q,
      kind,
      includeArchived: includeArchived === 'true',
    });
  }

  @Post('materials')
  @ApiOperation({ summary: 'Create or upsert a study material in the library' })
  createMaterial(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateStudyMaterialDto,
  ) {
    return this.studyService.createOrUpsertMaterial(user.id, dto);
  }

  @Patch('materials/:id')
  @ApiOperation({ summary: 'Update or archive/unarchive a study material' })
  updateMaterial(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStudyMaterialDto,
  ) {
    return this.studyService.updateMaterial(user.id, id, dto);
  }

  @Delete('materials/:id')
  @ApiOperation({ summary: 'Delete a study material' })
  deleteMaterial(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studyService.deleteMaterial(user.id, id);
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
