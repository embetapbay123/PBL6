import { Controller, Get, Post, Delete, Body, Param, Req, UseGuards, HttpCode } from '@nestjs/common';
import { AuthGuard, Roles } from '../../../shared/src/auth';
import { WalletService, AddBankLinkDto, WithdrawDto } from './wallet.service';

@Controller('me/wallet')
@UseGuards(AuthGuard)
@Roles('CUSTOMER')
export class WalletController {
  private readonly service = new WalletService();

  @Get()
  getWallet(@Req() request: any) {
    return this.service.getWallet(request.auth.user_id);
  }

  @Post('topup-qr')
  @HttpCode(200)
  createTopupQr(@Body() body: { amount_vnd: number }, @Req() request: any) {
    return this.service.createTopupQr(request.auth.user_id, Number(body.amount_vnd));
  }

  @Post('bank-links')
  addBankLink(@Body() body: AddBankLinkDto, @Req() request: any) {
    return this.service.addBankLink(request.auth.user_id, body);
  }

  @Delete('bank-links/:id')
  deleteBankLink(@Param('id') id: string, @Req() request: any) {
    return this.service.deleteBankLink(request.auth.user_id, id);
  }

  @Post('withdraw')
  @HttpCode(200)
  withdraw(@Body() body: WithdrawDto, @Req() request: any) {
    return this.service.withdraw(request.auth.user_id, body);
  }

  @Post('pay-order')
  @HttpCode(200)
  payOrder(@Body() body: { order_id: string }, @Req() request: any) {
    return this.service.payOrder(request.auth.user_id, body.order_id, request.correlationId);
  }
}
