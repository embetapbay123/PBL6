import 'reflect-metadata';
import {randomUUID} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DataSource} from 'typeorm';
import bcrypt from 'bcryptjs';
let mockDb:DataSource;
jest.mock('../../shared/src/database',()=>({get database(){return mockDb;}}));
import {AuthService} from '../../identity-store-service/src/auth/auth.service';

const suite=process.env.M3_TEST_DATABASE_URL?describe:describe.skip;
suite('registration credentials belong to the verified email token',()=>{
  let root:DataSource,schema:string;
  const sent:Array<{email:string;token:string}>=[];
  const auth=new AuthService({async sendVerificationEmail(email,token){sent.push({email,token});},async sendPasswordResetEmail(){}});
  beforeAll(async()=>{
    root=await new DataSource({type:'postgres',url:process.env.M3_TEST_DATABASE_URL}).initialize();schema='registration_'+randomUUID().replace(/-/g,'');await root.query('CREATE SCHEMA '+schema);
    mockDb=await new DataSource({type:'postgres',url:process.env.M3_TEST_DATABASE_URL,extra:{options:'-csearch_path='+schema+',public'}}).initialize();
    const dir=resolve(__dirname,'../../identity-store-service/migrations');for(const file of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort())await mockDb.query(readFileSync(resolve(dir,file),'utf8'));
    await mockDb.query("INSERT INTO role(code,scope,status) VALUES('CUSTOMER','GLOBAL','ACTIVE')");
  });
  afterAll(async()=>{if(mockDb?.isInitialized)await mockDb.destroy();if(root?.isInitialized){if(/^registration_[a-f0-9]{32}$/.test(schema))await root.query('DROP SCHEMA '+schema+' CASCADE');await root.destroy();}});
  test('each link activates its own registration and ends the others',async()=>{
    const email='owner-'+randomUUID()+'@example.test';
    await auth.register(email,'first-password-123','First registration');const first=sent.at(-1)!;
    await auth.register(email,'mailbox-owner-password-456','Mailbox owner');const second=sent.at(-1)!;
    await auth.verify(second.token);
    await expect(auth.verify(first.token)).rejects.toMatchObject({status:400});
    expect(await mockDb.query('SELECT 1 FROM one_time_token WHERE pending_password_hash IS NOT NULL')).toHaveLength(0);
    const [user]=await mockDb.query('SELECT u.status,u.password_hash,p.display_name FROM "user" u JOIN customer_profile p ON p.user_id=u.id WHERE u.email=$1',[email]);
    expect(user.status).toBe('ACTIVE');expect(user.display_name).toBe('Mailbox owner');
    expect(await bcrypt.compare('first-password-123',user.password_hash)).toBe(false);expect(await bcrypt.compare('mailbox-owner-password-456',user.password_hash)).toBe(true);
    await expect(auth.verify(second.token)).rejects.toMatchObject({status:400});
    const count=sent.length;await auth.register(email,'unverified-replacement','Other');expect(sent).toHaveLength(count);
    expect((await mockDb.query('SELECT password_hash FROM "user" WHERE email=$1',[email]))[0].password_hash).toBe(user.password_hash);
  });
  test('a stranger registering the same email cannot cancel the owner link or replace the owner password',async()=>{
    const email='victim-'+randomUUID()+'@example.test';
    await auth.register(email,'owner-password-123','Owner');const own=sent.at(-1)!;
    await auth.register(email,'stranger-password-456','Stranger');
    await auth.verify(own.token);
    const [user]=await mockDb.query('SELECT u.status,u.password_hash,p.display_name FROM "user" u JOIN customer_profile p ON p.user_id=u.id WHERE u.email=$1',[email]);
    expect(user).toMatchObject({status:'ACTIVE',display_name:'Owner'});expect(await bcrypt.compare('owner-password-123',user.password_hash)).toBe(true);
    await expect(auth.verify(sent.at(-1)!.token)).rejects.toMatchObject({status:400});
  });
});
