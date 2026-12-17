// npm --prefix frontend ci, local JWT test key pair and Docker Compose v2 required.
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const suites = process.argv.slice(2);
if (!suites.length) suites.push('web', 'curated', 'runtime');
for (const name of suites) {
  if (!['web','curated','runtime'].includes(name)) throw Error('Unknown suite: '+name);
}
const project = suites.length===1 && suites[0]!=='runtime' ? 'pbl6-pw-'+suites[0] : 'pbl6-pw';
const envFile = '.tmp/'+project+'.env';
const compose = ['compose','--env-file',envFile,'-p',project,'-f','infrastructure/compose.yaml','-f','infrastructure/compose.playwright.yaml'];
const env = {...process.env};
const secrets = ('POSTGRES_PASSWORD M1_DB_PASSWORD M2_DB_PASSWORD M3_DB_PASSWORD M4_DB_PASSWORD RABBIT_PASSWORD '+
  'M1_INTERNAL_KEY M2_INTERNAL_KEY M3_INTERNAL_KEY M4_INTERNAL_KEY SEED_PASSWORD SANDBOX_WEBHOOK_SECRET SEPAY_WEBHOOK_SECRET '+
  'DELIVERY_DB_PASSWORD DELIVERY_API_KEY DELIVERY_OPERATOR_PASSWORD DELIVERY_SESSION_KEY DELIVERY_WEBHOOK_SECRET').split(' ');
const settings = Object.fromEntries(secrets.map(key=>[key,randomBytes(24).toString('hex')]));
Object.assign(settings,{SITE_ADDRESS:':80',GATEWAY_HTTP_BIND:'127.0.0.1:18080',GATEWAY_HTTPS_BIND:'127.0.0.1:18081',
  WEB_ORIGIN:'http://127.0.0.1:3109',COOKIE_SECURE:'false',EMAIL_ADAPTER:'capture',AI_MODE:'mock',DEMO_LOGIN_ENABLED:'1'});
// Compose shell variables take precedence over --env-file. Never inherit live provider credentials.
const composeVars = new Set([...readFileSync('infrastructure/compose.yaml','utf8').matchAll(/\$\{([A-Z0-9_]+)/g)].map(match=>match[1]));
for(const key of Object.keys(env)) {
  if (composeVars.has(key) || key in settings || /^(COMPOSE_|CORE_FIX_|PBL6_PLAYWRIGHT_|VITE_|REFUND_|DEMO_)/.test(key)) delete env[key];
}
function run(program,args,options={}){
  const result=spawnSync(program,args,{env,stdio:'inherit',...options});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error(program+' '+args[0]+' exited '+result.status);
  return result.stdout?.trim();
}
const docker=(...args)=>run('docker',[...compose,...args]);
const capture=(...args)=>run('docker',args,{encoding:'utf8',stdio:['ignore','pipe','inherit']});
const liveFlags = {
  CORE_FIX_ADDRESS:'1',
  CORE_FIX_ADMIN_AUDIT:'1',
  CORE_FIX_ADMIN_CONTEXT:'1',
  CORE_FIX_ADMIN_WORKFLOWS:'1',
  CORE_FIX_AUTH_JOURNEY:'1',
  CORE_FIX_AVAILABILITY:'1',
  CORE_FIX_CART_CHECKOUT:'1',
  CORE_FIX_CART_USABILITY:'1',
  CORE_FIX_CATALOG_PUBLISH:'1',
  CORE_FIX_CHAINS:'1',
  CORE_FIX_CHECKOUT:'1',
  CORE_FIX_COD_REFUND_ACCESS:'1',
  CORE_FIX_DELIVERY_ACCEPTANCE:'1',
  CORE_FIX_DELIVERY_SCOPE:'1',
  CORE_FIX_DEMO:'1',
  CORE_FIX_EXCHANGE:'1',
  CORE_FIX_EXCHANGE_BASELINE:'1',
  CORE_FIX_EXCHANGE_LINES:'1',
  CORE_FIX_EXCHANGE_WRITER:'1',
  CORE_FIX_FAVORITES_REVIEWS:'1',
  CORE_FIX_FINANCIAL:'1',
  CORE_FIX_FIXTURE_RATE:'1',
  CORE_FIX_FULFILLMENT:'1',
  CORE_FIX_IDENTITY:'1',
  CORE_FIX_MESSAGING:'1',
  CORE_FIX_MODERATION_REASON:'1',
  CORE_FIX_ONBOARDING:'1',
  CORE_FIX_OPERATIONAL_READBACK:'1',
  CORE_FIX_REFUND_LOST_ACK:'1',
  CORE_FIX_REFUND_RECOVERY:'1',
  CORE_FIX_REFUND_RECOVERY_BASELINE:'1',
  CORE_FIX_RUNTIME:'1',
  CORE_FIX_SEARCH_OPERATIONS:'1',
  CORE_FIX_SELLER_CATALOG:'1',
  CORE_FIX_SESSION:'1',
  CORE_FIX_STAFF:'1',
  CORE_FIX_STOCK_CHAIN:'1',
  CORE_FIX_STORE_AUDIT:'1',
  CORE_FIX_STORE_CONTEXT:'1',
  CORE_FIX_UI_MATRIX:'1',
  CORE_FIX_VARIANT_TAXONOMY:'1',
  CORE_FIX_VOUCHER_CAP:'1',
  CORE_FIX_ZERO_DUE:'1',
  CURATED_CATALOG_REVIEW:'1',
  SELLER_REVIEW_QA:'1',
  UI_REVIEW_LIVE:'1',
};
for (const key of Object.keys(liveFlags)) delete env[key];
function check(suite,workers){
  const web=suite==='web';
  const childEnv = {...env,...(web?{}:liveFlags),E2E_REAL_MESSAGING:'1',PBL6_PLAYWRIGHT_SUITE:suite,
    SEED_PASSWORD:settings.SEED_PASSWORD,WEB_TEST_URL:env.WEB_ORIGIN,
    VITE_DEV_PROXY_TARGET:'http://'+env.GATEWAY_HTTP_BIND};
  run(process.execPath,['node_modules/@playwright/test/cli.js','test','--workers='+workers,'--output=../.tmp/playwright-'+suite],
    {cwd:'frontend',env:childEnv});
}
for(const kind of ['container','volume']){
  const args=kind==='container'?['ps','-aq']:['volume','ls','-q'];
  if(capture(...args,'--filter','label=com.docker.compose.project='+project))throw Error('Existing '+project+' '+kind+' found. Use a fresh disposable project.');
}
mkdirSync('.tmp',{recursive:true});
writeFileSync(envFile,Object.entries(settings).map(([k,v])=>k+'='+v).join('\n')+'\n',{flag:'wx',mode:0o600});
try{
  docker('build','m1','m3','m4');
  // A clean database per phase keeps the curated catalog and the standard seed independent.
  for (const [index, suite] of suites.entries()) {
    const web = suite === 'web', curated = suite === 'curated';
    env.WEB_ORIGIN = web ? 'http://127.0.0.1:38572' : curated ? 'http://127.0.0.1:3119' : settings.WEB_ORIGIN;
    env.GATEWAY_HTTP_BIND = web ? '127.0.0.1:18082' : curated ? '127.0.0.1:18084' : settings.GATEWAY_HTTP_BIND;
    env.GATEWAY_HTTPS_BIND = web ? '127.0.0.1:18083' : curated ? '127.0.0.1:18085' : settings.GATEWAY_HTTPS_BIND;
    env.DEMO_LOGIN_ENABLED = web ? '0' : '1';
    docker('up','-d','--no-build','postgres','redis','rabbitmq','integration-money','delivery','edge-guard');
    docker('run','--rm','tools');
    if (suite !== 'curated') docker('run','--rm','tools','node','dist/shared/src/seed.js');
    docker('up','-d','--no-build','gateway','worker-m1','worker-m2','worker-m3','worker-m4','worker-refund','integration-money');
    run(process.execPath, ['-e', `
      const timer = setInterval(async () => {
        try {
          const response = await fetch('http://' + process.env.GATEWAY_HTTP_BIND + '/api/v1/products?size=1', {signal: AbortSignal.timeout(3000)});
          if (response.ok) process.exit(0);
        } catch { /* service starting */ }
      }, 1000);
      setTimeout(() => { clearInterval(timer); console.error('Gateway not ready'); process.exit(1); }, 90000);
    `]);
    if (suite === 'curated') docker('run','--rm','-v',process.cwd()+'/scripts:/scripts:ro','-v',process.cwd()+'/data:/data:ro','-e','DEMO_PUBLIC_ORIGIN='+env.WEB_ORIGIN,
      '-e','DEMO_SEED_ALLOWED=1','tools','node','/scripts/seed_demo_base_curated.cjs','--apply');
    check(suite, suite === 'web' ? 4 : 1);
    if (index + 1 < suites.length) docker('down','--volumes');
  }
}finally{
  docker('down','--volumes');
  rmSync(envFile);
}
