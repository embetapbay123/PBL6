import { Controller, Delete, Get, Post, Put, Param, Req, UseGuards, HttpCode } from '@nestjs/common';
import { AuthGuard, Roles } from '../../../shared/src/auth';
import { MessagingService } from './messaging.service';

@Controller() @UseGuards(AuthGuard)
export class MessagingController {
  private readonly service=new MessagingService();
  @Post('me/conversations') @Roles('CUSTOMER')
  start(@Req() request:any){return this.service.start(request.contract.body.store_id,request.auth,request.contract.body.order_id,request.correlationId);}
  @Get('me/conversations') @Roles('CUSTOMER')
  ownList(@Req() request:any){const {page,size,q,unread}=request.contract.query;return this.service.list(request.auth,'CUSTOMER',page,size,q,false,unread);}
  @Post('me/conversations/:id/preferences') @HttpCode(200) @Roles('CUSTOMER')
  ownPreferences(@Param('id') id:string,@Req() request:any){return this.service.setPreferences(id,request.contract.body,request.auth,'CUSTOMER');}
  @Delete('me/conversations/:id') @HttpCode(204) @Roles('CUSTOMER')
  deleteOwn(@Param('id') id:string,@Req() request:any){return this.service.deleteOwn(id,request.auth);}
  @Get('store/conversations') @Roles('STORE_OWNER','SELLER')
  storeList(@Req() request:any){const {page,size,q,archived,unread}=request.contract.query;return this.service.list(request.auth,'STORE',page,size,q,archived,unread);}
  @Post('store/conversations/:id/preferences') @HttpCode(200) @Roles('STORE_OWNER','SELLER')
  storePreferences(@Param('id') id:string,@Req() request:any){return this.service.setPreferences(id,request.contract.body,request.auth,'STORE');}
  @Get('store/conversations/quick-replies') @Roles('STORE_OWNER','SELLER')
  quickReplies(@Req() request:any){return this.service.quickReplies(request.auth);}
  @Put('store/conversations/quick-replies') @Roles('STORE_OWNER','SELLER')
  replaceQuickReplies(@Req() request:any){return this.service.replaceQuickReplies(request.contract.body,request.auth);}
  @Post('store/conversations/:id/read') @HttpCode(200) @Roles('STORE_OWNER','SELLER')
  read(@Param('id') id:string,@Req() request:any){return this.service.markRead(id,request.contract.body.message_id,request.auth);}
  @Post('store/conversations/:id/archive') @HttpCode(200) @Roles('STORE_OWNER','SELLER')
  archive(@Param('id') id:string,@Req() request:any){return this.service.archive(id,request.contract.body.archived,request.auth);}
  @Get('me/conversations/:id/messages') @Roles('CUSTOMER')
  ownHistory(@Param('id') id:string,@Req() request:any){const {page,size}=request.contract.query;return this.service.history(id,request.auth,'CUSTOMER',page,size);}
  @Get('store/conversations/:id/messages') @Roles('STORE_OWNER','SELLER')
  storeHistory(@Param('id') id:string,@Req() request:any){const {page,size}=request.contract.query;return this.service.history(id,request.auth,'STORE',page,size);}
  @Post('me/conversations/:id/messages') @Roles('CUSTOMER')
  ownSend(@Param('id') id:string,@Req() request:any){return this.service.send(id,request.contract.body,request.auth,'CUSTOMER',request.correlationId);}
  @Post('store/conversations/:id/messages') @Roles('STORE_OWNER','SELLER')
  storeSend(@Param('id') id:string,@Req() request:any){return this.service.send(id,request.contract.body,request.auth,'STORE',request.correlationId);}
}
