import {OwnChatMediaController,StoreChatMediaController} from './messaging/media.controller';
import {StorefrontController} from './store/storefront.controller';
import {AuditActorsController} from './administration/audit-actors.controller';
import {storeAuditController} from '../../shared/src/store-audit';
import { auditLogController } from '../../shared/src/audit-log';
import { ContextInternalController } from './auth/context.internal.controller';
process.env.SERVICE_ID = 'M3';
import { bootstrap } from '../../shared/src/bootstrap';
import { REQUIRED_SCHEMA } from './schema';
import { entities } from './entities';
import { AuthService } from './auth/auth.service';
import { useLocalContext } from '../../shared/src/auth';
import { createEmailAdapter } from './auth/smtp-email.adapter';
import { createAuthInvalidationInterceptor } from './auth/auth-invalidation.interceptor';
import { config } from '../../shared/src/config';
import { AuthSkeletonController } from './auth/auth.skeleton.controller';
import { ProfileSkeletonController } from './profile/profile.skeleton.controller';
import { StoreInternalController, StoreSkeletonController } from './store/store.skeleton.controller';
import { StaffSkeletonController } from './staff/staff.skeleton.controller';
import { AdministrationSkeletonController } from './administration/administration.skeleton.controller';
import { AuthController } from './auth/auth.controller';
import { MessagingController } from './messaging/messaging.controller';
// Built inside the promise so a missing email configuration is reported as a startup failure.
Promise.resolve().then(()=>{
  const auth=new AuthService(createEmailAdapter(process.env));
  useLocalContext(token=>auth.resolve(token));
  return bootstrap('M3',[StorefrontController,auditLogController('M3'),storeAuditController('M3'),AuditActorsController,MessagingController,OwnChatMediaController,StoreChatMediaController,ContextInternalController,AuthController,AuthSkeletonController,ProfileSkeletonController,StoreSkeletonController,StoreInternalController,StaffSkeletonController,AdministrationSkeletonController],{requiredSchema:REQUIRED_SCHEMA,entities,providers:[{provide:AuthService,useValue:auth}],interceptors:[createAuthInvalidationInterceptor(config('M3').redisUrl)]});
}).catch((error: unknown)=>{
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  console.error(`Startup failed: ${detail}`);
  process.exit(1);
});
