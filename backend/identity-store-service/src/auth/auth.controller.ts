import { Body, Controller, Get, Post, HttpCode, Req, Res, Query, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { AuthGuard, Public, ServiceGuard, ServiceCallers, equalSecret, verifyService } from '../../../shared/src/auth';
import { config } from '../../../shared/src/config';
import { StoreService } from '../store/store.service';
import { ActiveStoresQueryDto, DemoLoginBodyDto } from '../../../shared/src/dtos.generated';
import { ApiError } from '../../../shared/src/errors';
import { ProfileService } from '../profile/profile.service';
import { AuthService } from './auth.service';
import { ConfirmResetPasswordDto, LoginDto, RefreshDto, RegisterDto, ResetPasswordDto, ChangePasswordDto, VerifyEmailDto } from './auth.dto';


@Controller() @UseGuards(AuthGuard)
export class AuthController {
  constructor(private readonly service: AuthService = new AuthService()) {}
  private readonly profiles = new ProfileService();
  private deliver(tokens: any, res: Response, web: boolean) {
    if (!web) return tokens;
    const secure = config('M3').secureCookie;
    res.cookie('pbl6_refresh',tokens.refresh_token,{httpOnly:true,secure,sameSite:'strict',path:'/api/v1/auth',maxAge:7*86400000});
    const csrf = randomBytes(24).toString('hex');
    res.cookie('pbl6_csrf',csrf,{httpOnly:false,secure,sameSite:'strict',path:'/',maxAge:7*86400000});
    const { refresh_token, ...safe } = tokens; return safe;
  }
  private getRefresh(req: Request, dto: RefreshDto) {
    const cookie = req.cookies?.pbl6_refresh;
    if (cookie) {
      const origin = req.headers.origin;
      const header = req.headers['x-csrf-token']; const csrf = req.cookies?.pbl6_csrf;
      if (origin !== config('M3').origin || typeof header !== 'string' || typeof csrf !== 'string' || !equalSecret(header, csrf)) throw new ApiError(403,'CSRF_REJECTED','Không xác minh được yêu cầu phiên.');
      return {token:cookie,web:true};
    }
    if (!dto.refresh_token) throw new ApiError(401,'UNAUTHENTICATED','Thiếu refresh token.');
    return {token:dto.refresh_token,web:false};
  }
  @Post('auth/register') @HttpCode(201) @Public()
  async register(@Body() dto: RegisterDto) {
    return this.service.register(dto.email, dto.password, dto.display_name);
  }
  @Post('auth/reset-password') @HttpCode(200) @Public()
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.service.resetPassword(dto.email);
  }
  @Post('auth/reset-password/confirm') @HttpCode(200) @Public()
  async confirmResetPassword(@Body() dto: ConfirmResetPasswordDto) {
    return this.service.confirmResetPassword(dto.token, dto.new_password);
  }
  @Post('auth/change-password') @HttpCode(200)
  async changePassword(@Body() dto: ChangePasswordDto, @Req() req: any) {
    const userId = req.auth?.user_id;
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    return this.service.changePassword(userId, dto.current_password, dto.new_password);
  }
  @Post('auth/verify-email') @HttpCode(200) @Public()
  async verify(@Body() dto: VerifyEmailDto) {
    return this.service.verify(dto.token);
  }
  @Post('auth/login') @HttpCode(200) @Public()
  async login(@Body() dto: LoginDto,@Req() req: Request,@Res({passthrough:true}) res: Response) {
    const web = dto.client_type === 'WEB';
    if (web && req.headers.origin !== config('M3').origin) throw new ApiError(403,'CSRF_REJECTED','Origin không hợp lệ.');
    return this.deliver(await this.service.login(dto.email,dto.password),res,web);
  }
  @Post('auth/demo-login') @HttpCode(200) @Public()
  async demoLogin(@Body() dto: DemoLoginBodyDto,@Req() req: Request,@Res({passthrough:true}) res: Response) {
    // Mặc định là web như trước; app gửi MOBILE và nhận refresh token trong nội dung, giống auth/login.
    const web = dto.client_type !== 'MOBILE';
    if (web && req.headers.origin !== config('M3').origin) throw new ApiError(403,'CSRF_REJECTED','Origin không hợp lệ.');
    res.setHeader('Cache-Control', 'no-store');
    return this.deliver(await this.service.demoLogin(dto.account),res,web);
  }
  @Post('auth/refresh') @HttpCode(200) @Public()
  async refresh(@Body() dto: RefreshDto,@Req() req: Request,@Res({passthrough:true}) res: Response) {
    const session = this.getRefresh(req,dto);
    return this.deliver(await this.service.refresh(session.token),res,session.web);
  }
  @Post('auth/logout') @HttpCode(200) @Public()
  async logout(@Body() dto: RefreshDto,@Req() req: Request,@Res({passthrough:true}) res: Response) {
    const session = this.getRefresh(req,dto);
    const access=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const result = access?await this.service.logoutAccess(access,session.web?session.token:undefined):await this.service.logout(session.token);
    if(!('cookie_session_changed' in result)||!result.cookie_session_changed){res.clearCookie('pbl6_refresh',{path:'/api/v1/auth'});res.clearCookie('pbl6_csrf',{path:'/'});}
    return result;
  }
  @Get('me/context') context(@Req() req: any) {
    const { access_token: _internalToken, ...context } = req.auth;
    return context;
  }
  @Get('me') async profile(@Req() req: any) {
    return new ProfileService().getProfile(req.auth.user_id);
  }
  @Post('internal/context') @HttpCode(200) @Public() @UseGuards(ServiceGuard) @ServiceCallers('M1','M2','M3','M4')
  async internalContext(@Req() req: Request,@Body() body: {token:string}) {
    const c = config('M3'); verifyService(req.headers,c.internalKeys,['M1','M2','M3','M4']);
    if (typeof body.token !== 'string') throw new ApiError(422,'VALIDATION_FAILED','Thiếu token.');
    return this.service.resolve(body.token);
  }
  @Get('internal/stores/active') @Public() @UseGuards(ServiceGuard) @ServiceCallers('M1','M2','M4')
  async activeStores(@Req() req: Request,@Query() query:ActiveStoresQueryDto) {
    verifyService(req.headers,config('M3').internalKeys,['M1','M2','M4']);
    return new StoreService().listActiveStoreIds(query);
  }
}
