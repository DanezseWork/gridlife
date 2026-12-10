import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CompleteSetupDto {
  @ApiProperty({
    description: 'Matches SETUP_TOKEN configured on the API server',
    example: 'my-one-time-setup-token',
  })
  @IsString()
  @IsNotEmpty()
  setupToken: string;

  @ApiProperty({ example: 'owner@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ minLength: 8, example: 'strong-passphrase' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ example: 'Alex' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;
}
