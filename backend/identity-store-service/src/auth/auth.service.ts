import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { database } from '../../../shared/src/database';
import { config, required } from '../../../shared/src/config';
import { ApiError } from '../../../shared/src/errors';
import { verifyToken } from '../../../shared/src/auth';
import { returnedRow } from '../../../shared/src/postgres-returning';
import { demoAccounts } from './demo-accounts';
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export interface IEmailAdapter {
  sendVerificationEmail(email: string, token: string): Promise<void>;
  sendPasswordResetEmail(email: string, token: string): Promise<void>;
  sendStaffInvitationEmail?(email: string): Promise<void>;
}
export class AuthService {
  constructor(private readonly emailAdapter?: IEmailAdapter) {}
  private deliveryAdapter(): IEmailAdapter {
    if (!this.emailAdapter) throw new ApiError(503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Email delivery is not configured.');
    return this.emailAdapter;
  }
  async sendStaffInvitationEmail(email: string) {
    const adapter = this.deliveryAdapter();
    if (!adapter.sendStaffInvitationEmail) throw new ApiError(503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Email delivery is not configured.');
    await adapter.sendStaffInvitationEmail(email);
  }
  async context(userId: string) {
    const [user] = await database.query('SELECT id,email,status,version FROM "user" WHERE id=$1',[userId]);
    if (!user || user.status !== 'ACTIVE') throw new ApiError(401,'SESSION_REVOKED','Phiên đăng nhập đã bị thu hồi.');
    const roleRows = await database.query('SELECT r.code FROM user_role ur JOIN role r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.status=\'ACTIVE\'',[userId]);
    const roles: string[] = roleRows.map((r: any) => r.code);
    const rolePermissionRows = await database.query(
      `SELECT DISTINCT p.code FROM user_role ur
       JOIN role r ON r.id=ur.role_id AND r.status='ACTIVE'
       JOIN role_permission rp ON rp.role_id=r.id
       JOIN permission p ON p.id=rp.permission_id WHERE ur.user_id=$1 ORDER BY p.code`,
      [userId],
    );
    const rolePermissions: string[] = rolePermissionRows.map((r: any) => r.code);
    const [member] = await database.query(
      `SELECT m.id AS membership_id,m.store_id,m.role,m.status,s.status AS store_status
       FROM store_membership m
       JOIN store s ON s.id=m.store_id
       WHERE m.user_id=$1 AND m.status='ACTIVE'
       ORDER BY m.joined_at DESC,m.id
       LIMIT 1`,
      [userId],
    );
    if (member) roles.push(member.role === 'OWNER' ? 'STORE_OWNER' : 'SELLER');
    const permissions = member ? (await database.query(
      `SELECT p.code
       FROM membership_permission mp
       JOIN permission p ON p.id=mp.permission_id
       WHERE mp.membership_id=$1`,
      [member.membership_id],
    )).map((p: any)=>p.code) : [];
    return {user_id:user.id, roles:[...new Set(roles)], role_permissions:rolePermissions, token_version:user.version,
      ...(member ? {store_membership:{store_id:member.store_id,role:member.role,status:member.status,store_status:member.store_status,permissions}} : {})};
  }
  async resolve(token: string) {
    const claims = verifyToken(token,config('M3').publicKey);
    const [session] = await database.query('SELECT id FROM refresh_session WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now()',[claims.sid,claims.sub]);
    if (!session) throw new ApiError(401,'SESSION_REVOKED','Phiên đăng nhập đã bị thu hồi.');
    return this.context(claims.sub!);
  }
  private issueAccess(userId: string, sid: string) {
    return jwt.sign({sid},readFileSync(required('JWT_PRIVATE_KEY_FILE'),'utf8'),{algorithm:'RS256',subject:userId,issuer:'pbl6-identity',audience:'pbl6-clients',expiresIn:'15m'});
  }

  async register(email: string, password: string, displayName?: string) {
    const adapter = this.deliveryAdapter();
    const [existing] = await database.query('SELECT id, status FROM "user" WHERE lower(email)=lower($1)', [email]);
    if (existing) {
      if (existing.status === 'PENDING') {
        const rawToken = randomBytes(32).toString('base64url');
        const hash = await bcrypt.hash(password, 10);
        const issued = await database.transaction(async manager => {
          const [current] = await manager.query('SELECT status FROM "user" WHERE id=$1 FOR UPDATE', [existing.id]);
          if (current?.status !== 'PENDING') return false;
          // Keep this registration on its own link: whoever asked for it is not known to own the mailbox yet.
          await manager.query(
            `INSERT INTO one_time_token(id, user_id, purpose, token_hash, expires_at, created_at, pending_password_hash, pending_display_name)
             VALUES($1, $2, 'EMAIL_VERIFICATION', $3, now() + interval '15 minutes', now(), $4, $5)`,
            [randomUUID(), existing.id, digest(rawToken), hash, displayName || email.split('@')[0]]
          );
          return true;
        });
        if (!issued) return { email_verified: false, message: 'Nếu email chưa được đăng ký, một liên kết xác thực đã được gửi.' };
        try { await adapter.sendVerificationEmail(email, rawToken); }
        catch (error) {
          await database.query(`UPDATE one_time_token SET consumed_at=now() WHERE token_hash=$1 AND purpose='EMAIL_VERIFICATION' AND consumed_at IS NULL`, [digest(rawToken)]);
          throw error instanceof ApiError ? error : new ApiError(503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Email delivery is temporarily unavailable.');
        }
      }
      return {
        email_verified: false,
        message: 'Nếu email chưa được đăng ký, một liên kết xác thực đã được gửi.'
      };
    }

    const hash = await bcrypt.hash(password, 10);
    const userId = randomUUID();
    const rawToken = randomBytes(32).toString('base64url');
    const name = displayName || email.split('@')[0];

    try {
      await database.transaction(async manager => {
        await manager.query(
          'INSERT INTO "user"(id, email, password_hash, status, created_at, version) VALUES($1, $2, $3, \'PENDING\', now(), 0)',
          [userId, email, hash]
        );
        await manager.query(
          'INSERT INTO customer_profile(id, user_id, display_name, phone, updated_at) VALUES($1, $2, $3, NULL, now())',
          [randomUUID(), userId, name]
        );
        const [customerRole] = await manager.query('SELECT id FROM role WHERE code=\'CUSTOMER\' AND status=\'ACTIVE\'');
        if (!customerRole) throw new Error('Required CUSTOMER role is not seeded');
        await manager.query(
          'INSERT INTO user_role(user_id, role_id, granted_at) VALUES($1, $2, now())',
          [userId, customerRole.id]
        );
        await manager.query(
          `INSERT INTO one_time_token(id, user_id, purpose, token_hash, expires_at, created_at)
           VALUES($1, $2, 'EMAIL_VERIFICATION', $3, now() + interval '15 minutes', now())`,
          [randomUUID(), userId, digest(rawToken)]
        );
      });
    } catch (error: any) {
      if (error?.code === '23505' && error?.constraint === 'user_email_lower_unique') {
        return { email_verified: false, message: 'Nếu email chưa được đăng ký, một liên kết xác thực đã được gửi.' };
      }
      throw error;
    }

    try { await adapter.sendVerificationEmail(email, rawToken); }
    catch (error) {
      await database.query(`UPDATE one_time_token SET consumed_at=now() WHERE token_hash=$1 AND purpose='EMAIL_VERIFICATION' AND consumed_at IS NULL`, [digest(rawToken)]);
      throw error instanceof ApiError ? error : new ApiError(503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Email delivery is temporarily unavailable.');
    }
    // Same body as for an existing email, so the response does not say which emails have accounts.
    return {
      email_verified: false,
      message: 'Nếu email chưa được đăng ký, một liên kết xác thực đã được gửi.'
    };
  }

  async verify(token: string) {
    const tokenHash = digest(token);
    await database.transaction(async manager => {
      // Serialize verification and re-registration on the account before locking tokens.
      const [target] = await manager.query("SELECT user_id FROM one_time_token WHERE token_hash=$1 AND purpose='EMAIL_VERIFICATION'", [tokenHash]);
      if (!target) throw new ApiError(400, 'INVALID_OR_CONSUMED_TOKEN', 'Mã xác thực không hợp lệ hoặc đã được sử dụng.');
      await manager.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [target.user_id]);
      const [tokenRow] = await manager.query(
        `SELECT id, user_id, expires_at, consumed_at, pending_password_hash, pending_display_name FROM one_time_token
         WHERE token_hash=$1 AND purpose='EMAIL_VERIFICATION' FOR UPDATE`,
        [tokenHash]
      );
      if (!tokenRow || tokenRow.consumed_at) {
        throw new ApiError(400, 'INVALID_OR_CONSUMED_TOKEN', 'Mã xác thực không hợp lệ hoặc đã được sử dụng.');
      }
      if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
        throw new ApiError(400, 'TOKEN_EXPIRED', 'Mã xác thực đã hết hạn.');
      }
      // One link wins; the other registrations for this email end here, together with their credentials.
      await manager.query(
        `UPDATE one_time_token SET consumed_at=COALESCE(consumed_at,now()),pending_password_hash=NULL,pending_display_name=NULL
         WHERE user_id=$1 AND purpose='EMAIL_VERIFICATION'`,
        [tokenRow.user_id]
      );
      const result = await manager.query(
        `UPDATE "user"
         SET status = 'ACTIVE', email_verified_at = now(), version = version + 1, password_hash = COALESCE($2, password_hash)
         WHERE id = $1 AND status = 'PENDING'
         RETURNING id`,
        [tokenRow.user_id, tokenRow.pending_password_hash ?? null]
      );
      if (!returnedRow(result)) {
        throw new ApiError(400, 'VERIFICATION_FAILED', 'Tài khoản không tồn tại hoặc đã kích hoạt.');
      }
      if (tokenRow.pending_display_name)
        await manager.query('UPDATE customer_profile SET display_name=$1,updated_at=now() WHERE user_id=$2', [tokenRow.pending_display_name, tokenRow.user_id]);
    });
    return { status: 'OK', message: 'Xác thực email thành công.' };
  }

  async demoLogin(account: string) {
    if (process.env.DEMO_LOGIN_ENABLED !== '1' || process.env.NODE_ENV === 'production')
      throw new ApiError(404, 'DEMO_LOGIN_UNAVAILABLE', 'Đăng nhập nhanh chưa được bật.');
    const email = Object.hasOwn(demoAccounts, account) ? demoAccounts[account] : undefined;
    if (!email) throw new ApiError(422, 'VALIDATION_FAILED', 'Tài khoản đăng nhập nhanh không hợp lệ.');
    const [user] = await database.query(`SELECT u.id FROM "user" u JOIN customer_profile p ON p.user_id=u.id
      WHERE u.email=$1 AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL`, [email]);
    if (!user) throw new ApiError(404, 'DEMO_LOGIN_UNAVAILABLE', 'Tài khoản này chưa sẵn sàng hoặc đã bị khóa.');
    return this.login(email, required('SEED_PASSWORD'));
  }
  async login(email: string,password: string) {
    const [user] = await database.query('SELECT id,password_hash,status FROM "user" WHERE lower(email)=lower($1)',[email]);
    const dummy = '$2b$10$8hVpt.bXmhHRfERkH5eDyOlEE8rfOySwvmXsMbSJDvjgeRcoDOkGq';
    const valid = await bcrypt.compare(password,user?.password_hash ?? dummy);
    if (!user || !valid || user.status !== 'ACTIVE') throw new ApiError(401,'INVALID_CREDENTIALS','Email hoặc mật khẩu không hợp lệ.');
    const sid = randomUUID(); const token = randomBytes(48).toString('base64url');
    await database.query('INSERT INTO refresh_session(id,user_id,token_hash,expires_at,family_id) VALUES($1,$2,$3,now()+interval \'7 days\',$1)',[sid,user.id,digest(token)]);
    return {access_token:this.issueAccess(user.id,sid),refresh_token:token,expires_at:new Date(Date.now()+900000).toISOString(),context:await this.context(user.id)};
  }
  async refresh(token: string) {
    const result = await database.transaction(async manager => {
      const [session] = await manager.query('SELECT * FROM refresh_session WHERE token_hash=$1 FOR UPDATE',[digest(token)]);
      if (!session) return {error:true};
      if (session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
        await manager.query('UPDATE refresh_session SET revoked_at=coalesce(revoked_at,now()) WHERE family_id=$1',[session.family_id]);
        return {error:true};
      }
      const [user] = await manager.query('SELECT status FROM "user" WHERE id=$1',[session.user_id]);
      if (!user || user.status !== 'ACTIVE') {
        await manager.query('UPDATE refresh_session SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=$1',[session.user_id]);
        return {error:true};
      }
      const replacement = randomBytes(48).toString('base64url');
      await manager.query('UPDATE refresh_session SET token_hash=$1 WHERE id=$2',[digest(replacement),session.id]);
      await manager.query('INSERT INTO refresh_session(id,user_id,token_hash,expires_at,revoked_at,family_id) VALUES($1,$2,$3,$4,now(),$5)',[randomUUID(),session.user_id,digest(token),session.expires_at,session.family_id]);
      return {sid:session.id,userId:session.user_id,token:replacement};
    });
    if ('error' in result) throw new ApiError(401,'SESSION_REVOKED','Phiên refresh không còn hiệu lực.');
    return {access_token:this.issueAccess(result.userId,result.sid),refresh_token:result.token,expires_at:new Date(Date.now()+900000).toISOString(),context:await this.context(result.userId)};
  }
  async logout(token: string) {
    await database.query('UPDATE refresh_session SET revoked_at=coalesce(revoked_at,now()) WHERE family_id IN (SELECT family_id FROM refresh_session WHERE token_hash=$1)',[digest(token)]);
    return { status: 'OK', message: 'Đăng xuất thành công.' };
  }
  async logoutAccess(accessToken:string,cookieToken?:string){
    let claims:jwt.JwtPayload;
    try{
      // An expired, correctly signed credential may only revoke its own session.
      // Normal access/refresh authentication keeps its strict expiry/reuse checks.
      const value=jwt.verify(accessToken,config('M3').publicKey,{algorithms:['RS256'],issuer:'pbl6-identity',audience:'pbl6-clients',ignoreExpiration:true});
      if(typeof value==='string'||typeof value.sub!=='string'||typeof value.sid!=='string')throw new Error('Invalid claims');claims=value;
    }catch{throw new ApiError(401,'UNAUTHENTICATED','Không xác minh được phiên cần đăng xuất.');}
    return database.transaction(async manager=>{
      const [target]=await manager.query('SELECT family_id FROM refresh_session WHERE id=$1 AND user_id=$2',[claims.sid,claims.sub]);
      if(!target)throw new ApiError(401,'SESSION_REVOKED','Phiên cần đăng xuất không còn tồn tại.');
      const [cookie]=cookieToken?await manager.query('SELECT family_id FROM refresh_session WHERE token_hash=$1',[digest(cookieToken)]):[];
      await manager.query('UPDATE refresh_session SET revoked_at=coalesce(revoked_at,now()) WHERE family_id=$1',[target.family_id]);
      return {status:'OK' as const,message:'Đã thu hồi phiên được yêu cầu.',cookie_session_changed:!!cookieToken&&cookie?.family_id!==target.family_id};
    });
  }
  async resetPassword(email: string) {
    const adapter = this.deliveryAdapter();
    const [user] = await database.query('SELECT id,status FROM "user" WHERE lower(email)=lower($1)', [email]);
    const genericMessage = 'Nếu email tồn tại trong hệ thống, link khôi phục đã được gửi.';
    if (!user || user.status !== 'ACTIVE') return { status: 'OK', message: genericMessage };
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = digest(rawToken);
    const created = await database.transaction(async manager => {
      const [lockedUser] = await manager.query('SELECT id,status FROM "user" WHERE id=$1 FOR UPDATE', [user.id]);
      if (!lockedUser || lockedUser.status !== 'ACTIVE') return false;
      await manager.query(`INSERT INTO one_time_token(id,user_id,purpose,token_hash,expires_at,created_at) VALUES($1,$2,'PASSWORD_RESET',$3,now()+interval '15 minutes',now())`, [randomUUID(), lockedUser.id, tokenHash]);
      return true;
    });
    if (created) {
      try {
        await adapter.sendPasswordResetEmail(email, rawToken);
      } catch (error) {
        await database.query('UPDATE one_time_token SET consumed_at=now() WHERE token_hash=$1 AND purpose=\'PASSWORD_RESET\' AND consumed_at IS NULL', [tokenHash]);
        throw error;
      }
    }
    return { status: 'OK', message: genericMessage };
  }
  async confirmResetPassword(rawToken: string, newPassword: string) {
    const tokenHash = digest(rawToken);
    await database.transaction(async manager => {
      const [tokenRow] = await manager.query(
        `SELECT id,user_id FROM one_time_token WHERE token_hash=$1 AND purpose='PASSWORD_RESET'`, [tokenHash]
      );
      if (!tokenRow) throw new ApiError(400, 'INVALID_TOKEN', 'Token không hợp lệ hoặc đã được sử dụng.');
      const [user] = await manager.query('SELECT id,status FROM "user" WHERE id=$1 FOR UPDATE', [tokenRow.user_id]);
      if (!user || user.status !== 'ACTIVE') throw new ApiError(400, 'INVALID_TOKEN', 'Token không hợp lệ hoặc tài khoản không hoạt động.');
      const [lockedToken] = await manager.query(
        `SELECT id,expires_at,consumed_at FROM one_time_token WHERE id=$1 AND purpose='PASSWORD_RESET' FOR UPDATE`, [tokenRow.id]
      );
      if (!lockedToken || lockedToken.consumed_at) throw new ApiError(400, 'INVALID_TOKEN', 'Token không hợp lệ hoặc đã được sử dụng.');
      if (new Date(lockedToken.expires_at).getTime() <= Date.now()) throw new ApiError(400, 'TOKEN_EXPIRED', 'Token đã hết hạn.');
      const hash = await bcrypt.hash(newPassword, 10);
      await manager.query('UPDATE "user" SET password_hash=$1,version=version+1 WHERE id=$2', [hash, user.id]);
      await manager.query(`UPDATE one_time_token SET consumed_at=now() WHERE user_id=$1 AND purpose='PASSWORD_RESET' AND consumed_at IS NULL`, [user.id]);
      await manager.query('UPDATE refresh_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [user.id]);
    });
    return { status: 'OK', message: 'Mật khẩu đã được khôi phục thành công.' };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    await database.transaction(async manager => {
      const [user] = await manager.query('SELECT id,password_hash,status FROM "user" WHERE id=$1 FOR UPDATE', [userId]);
      if (!user || user.status !== 'ACTIVE') throw new ApiError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ.');
      const valid = await bcrypt.compare(currentPassword, user.password_hash);
      if (!valid) throw new ApiError(400, 'INVALID_CREDENTIALS', 'Mật khẩu hiện tại không chính xác.');
      const hash = await bcrypt.hash(newPassword, 10);
      await manager.query('UPDATE "user" SET password_hash=$1,version=version+1 WHERE id=$2', [hash, userId]);
      await manager.query(`UPDATE one_time_token SET consumed_at=now() WHERE user_id=$1 AND purpose='PASSWORD_RESET' AND consumed_at IS NULL`, [userId]);
      await manager.query('UPDATE refresh_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
    });
    return { status: 'OK', message: 'Đổi mật khẩu thành công.' };
  }
}
