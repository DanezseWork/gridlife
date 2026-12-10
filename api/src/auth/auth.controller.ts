import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ClientIpThrottlerGuard } from '../common/guards/client-ip-throttler.guard';
import { ApiWrappedCreatedResponseModel } from '../common/swagger/api-response.helpers';
import { AuthService } from './auth.service';
import { LoginResponseDto } from './dto/login-response.dto';
import { LoginDto } from './dto/login.dto';
import { Public } from './public.decorator';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @UseGuards(ClientIpThrottlerGuard)
  @Post('login')
  @ApiOperation({ summary: 'Login and receive a JWT bearer token' })
  @ApiWrappedCreatedResponseModel(LoginResponseDto, 'Authenticated')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }
}
