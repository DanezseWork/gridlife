import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { ClientIpThrottlerGuard } from '../common/guards/client-ip-throttler.guard';
import {
  ApiWrappedCreatedResponse,
  ApiWrappedOkResponse,
} from '../common/swagger/api-response.helpers';
import { CompleteSetupDto } from './dto/setup.dto';
import { SetupService } from './setup.service';

@ApiTags('setup')
@Controller('setup')
export class SetupController {
  constructor(private readonly setupService: SetupService) {}

  @Public()
  @Get('status')
  @ApiOperation({ summary: 'Check whether first-run owner setup is needed' })
  @ApiWrappedOkResponse('Setup status')
  getStatus() {
    return this.setupService.getStatus();
  }

  @Public()
  @UseGuards(ClientIpThrottlerGuard)
  @Post()
  @ApiOperation({
    summary:
      'Claim a fresh deployment by creating the single owner account (requires SETUP_TOKEN)',
  })
  @ApiWrappedCreatedResponse('Created owner and returned JWT')
  completeSetup(@Body() dto: CompleteSetupDto) {
    return this.setupService.completeSetup(dto);
  }
}
