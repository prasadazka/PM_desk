import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser, LoginResponse } from '@pm-desk/types';
import type { Request, Response } from 'express';

import {
  AllowWithPendingPasswordChange,
  CurrentUser,
  Public,
} from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import { AuthService, REFRESH_COOKIE, type SessionResult } from './auth.service';
import { ChangePasswordDto, LoginDto } from './dto';

/**
 * Sign-in throttling, read once at boot.
 *
 * Tight by default so password guessing is expensive. Configurable because an
 * end-to-end suite signs in far more often than a person does, and because
 * `MAX_FAILED_LOGINS` and the lockout window are already tunable — this one
 * should not be the exception baked into a decorator.
 */
const LOGIN_LIMIT = Number(process.env.LOGIN_RATE_LIMIT ?? 10);
const LOGIN_WINDOW_MS = Number(process.env.LOGIN_RATE_WINDOW_MS ?? 60_000);
const REFRESH_LIMIT = Number(process.env.REFRESH_RATE_LIMIT ?? 60);

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /**
   * There is no companion signup route, by design. Accounts are created from
   * inside the app by an admin or a manager; nobody can self-register.
   */
  @Public()
  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: LOGIN_WINDOW_MS } })
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const session = await this.auth.login(dto, request);
    this.setRefreshCookie(response, session);
    return session.response;
  }

  @Public()
  @Throttle({ default: { limit: REFRESH_LIMIT, ttl: LOGIN_WINDOW_MS } })
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Exchange the refresh cookie for a new access token' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const session = await this.auth.refresh(this.readRefreshCookie(request), request);
    this.setRefreshCookie(response, session);
    return session.response;
  }

  @ApiBearerAuth()
  @AllowWithPendingPasswordChange()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke the current session' })
  async logout(
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(this.readRefreshCookie(request), user.id, request);
    response.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  }

  @ApiBearerAuth()
  @AllowWithPendingPasswordChange()
  @Get('me')
  @ApiOperation({ summary: 'The signed-in user, with their capabilities' })
  async me(@CurrentUser() user: RequestUser): Promise<AuthUser> {
    return this.auth.me(user.id);
  }

  /**
   * Reachable while `mustChangePassword` is set — it is the only thing a
   * freshly created account can do.
   */
  @ApiBearerAuth()
  @AllowWithPendingPasswordChange()
  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: LOGIN_WINDOW_MS } })
  @Post('password')
  @HttpCode(200)
  @ApiOperation({ summary: 'Change your own password' })
  async changePassword(
    @CurrentUser() user: RequestUser,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const session = await this.auth.changePassword(user.id, dto, request);
    this.setRefreshCookie(response, session);
    return session.response;
  }

  // --- cookie plumbing ---------------------------------------------------

  private readRefreshCookie(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, string> | undefined;
    return cookies?.[REFRESH_COOKIE];
  }

  private setRefreshCookie(response: Response, session: SessionResult): void {
    response.cookie(REFRESH_COOKIE, session.refreshToken, {
      httpOnly: true,
      // `lax` is enough: the web app and the API are same-site in both dev
      // (localhost, different ports) and production (app + api subdomains).
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      // Scoped so the token is not attached to every ordinary API call.
      path: '/api/v1/auth',
      expires: session.refreshExpiresAt,
    });
  }
}
