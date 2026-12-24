// Dựng một bản PBL6 riêng (backend thật, cơ sở dữ liệu mới) trên máy này để thử luồng bằng đơn thật.
//   node .claude/skills/pbl6-flows/scripts/stack.mjs up      dựng và nạp dữ liệu mẫu gọn (32 sản phẩm, chưa có đơn)
//   node .claude/skills/pbl6-flows/scripts/stack.mjs up full  nạp bộ đầy đủ: 103 sản phẩm, hơn 300 đơn ở mọi trạng thái, mất vài phút
//   node .claude/skills/pbl6-flows/scripts/stack.mjs seed --open  thêm đơn đang mở vào bộ đầy đủ
//   node .claude/skills/pbl6-flows/scripts/stack.mjs logs worker-m2
//   node .claude/skills/pbl6-flows/scripts/stack.mjs down    xóa hẳn bản này, kể cả dữ liệu
// Chỉ đụng tới project Docker "pbl6-flow". Không tải ảnh nào, không dùng tới demo.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../../../', import.meta.url));
export const project = 'pbl6-flow';
export const base = 'http://127.0.0.1:18090';
const dir = path.join(root, '.tmp', project);
const slash = (value) => value.replaceAll('\\', '/');
const at = (...parts) => slash(path.join(root, ...parts));
const file = (name) => slash(path.join(dir, name));

/** Compose lấy biến của shell trước tệp env, nên bỏ hết biến trùng tên để không lẫn khóa thật. */
function cleanEnv() {
  const env = { ...process.env };
  const used = new Set([...readFileSync(at('infrastructure/compose.yaml'), 'utf8').matchAll(/\$\{([A-Z0-9_]+)/g)].map((m) => m[1]));
  for (const key of Object.keys(env)) if (used.has(key) || /^(COMPOSE_|REFUND_|DEMO_|SHIPPING_)/.test(key)) delete env[key];
  return env;
}
export const composeArgs = (...args) => [
  'compose', '--env-file', file('env'), '-p', project,
  '-f', at('infrastructure/compose.yaml'), '-f', at('infrastructure/compose.playwright.yaml'), '-f', file('over.yaml'), ...args,
];
export const dockerEnv = cleanEnv();
function docker(...args) {
  const result = spawnSync('docker', composeArgs(...args), { cwd: root, env: dockerEnv, stdio: 'inherit' });
  if (result.status !== 0) throw Error('docker compose ' + args[0] + ' lỗi, mã ' + result.status);
}
export const secret = (key) => readFileSync(file('env'), 'utf8').match(new RegExp('^' + key + '=(.*)$', 'm'))[1];

function writeFiles() {
  mkdirSync(path.join(dir, 'empty'), { recursive: true });
  const secrets = 'POSTGRES_PASSWORD M1_DB_PASSWORD M2_DB_PASSWORD M3_DB_PASSWORD M4_DB_PASSWORD RABBIT_PASSWORD M1_INTERNAL_KEY M2_INTERNAL_KEY M3_INTERNAL_KEY M4_INTERNAL_KEY SEED_PASSWORD SANDBOX_WEBHOOK_SECRET SEPAY_WEBHOOK_SECRET DELIVERY_DB_PASSWORD DELIVERY_API_KEY DELIVERY_OPERATOR_PASSWORD DELIVERY_SESSION_KEY DELIVERY_WEBHOOK_SECRET';
  const settings = {
    ...Object.fromEntries(secrets.split(' ').map((key) => [key, randomBytes(24).toString('hex')])),
    SITE_ADDRESS: ':80', GATEWAY_HTTP_BIND: '127.0.0.1:18090', GATEWAY_HTTPS_BIND: '127.0.0.1:18091', WEB_ORIGIN: base,
    COOKIE_SECURE: 'false', EMAIL_ADAPTER: 'capture', AI_MODE: 'mock', DEMO_LOGIN_ENABLED: '1', SHIPPING_ENABLED: '1',
  };
  writeFileSync(file('env'), Object.entries(settings).map(([k, v]) => k + '=' + v).join('\n') + '\n', { mode: 0o600 });

  // Chạy đúng bản backend/dist và migration đang có trên máy, không phải bản nằm sẵn trong ảnh.
  const mounts = ['backend/dist', 'backend/catalog-service/migrations', 'backend/commerce-service/migrations',
    'backend/identity-store-service/migrations', 'backend/delivery-service/migrations', 'backend/ai-service/migrations',
    'backend/delivery-service/public'].map((dirName) => `      - ${at(dirName)}:/app/${dirName}:ro`).join('\n');
  // compose.playwright.yaml đặt REFUND_DESTINATION=provider; bản thật hoàn vào ví.
  const wallet = '    environment:\n      REFUND_DESTINATION: wallet\n';
  const services = ['m1', 'm2', 'm3', 'worker-m1', 'worker-m2', 'worker-m3', 'worker-refund', 'delivery', 'tools', 'integration-money']
    .map((name) => `  ${name}:\n${['m2', 'worker-m2', 'worker-refund'].includes(name) ? wallet : ''}    volumes:\n${mounts}`).join('\n');
  const web = existsSync(at('artifacts/ui-dist/index.html')) ? at('artifacts/ui-dist') : file('empty');
  writeFileSync(file('over.yaml'), `services:\n${services}\n  gateway:\n    depends_on: !override [m1, m2, m3]\n    volumes: !override\n      - ${file('Caddyfile')}:/etc/caddy/Caddyfile:ro\n      - ${web}:/srv:ro\n`);

  // Cùng bảng định tuyến với bản thật; bỏ chốt chặn tần suất và AI, trang web lấy từ bản build trên máy.
  const caddy = readFileSync(at('infrastructure/Caddyfile'), 'utf8').replaceAll('\r\n', '\n')
    .replace(/^ *# BEGIN PBL6 EDGE GUARD[\s\S]*?# END PBL6 EDGE GUARD\n/m, '')
    .replace('m4:3104', 'm2:9')
    .replace('reverse_proxy web:3000', 'root * /srv\n    try_files {path} /index.html\n    file_server');
  if (/edge-guard|m4:|web:3000/.test(caddy)) throw Error('infrastructure/Caddyfile đã đổi cấu trúc. Sửa phần thay thế trong stack.mjs.');
  writeFileSync(file('Caddyfile'), caddy);
}

/** Bộ đầy đủ. Ảnh đọc thẳng từ thư mục trên máy. */
function seedFull(...args) {
  // Một tiến trình chỉ tạo 3 vận đơn mỗi 5 giây; hàng trăm đơn cùng lúc cần thêm bản sao trong lúc nạp.
  const workers = (n) => docker('up', '-d', '--no-build', '--no-deps', '--pull', 'never', '--scale', 'worker-m2=' + n, 'worker-m2');
  workers(4);
  try {
    docker('run', '--rm', '--pull', 'never', '-v', at('scripts') + ':/scripts:ro', '-v', at('data') + ':/data:ro', '-v', at('frontend/public/catalog') + ':/catalog:ro',
      '-e', 'DEMO_PUBLIC_ORIGIN=' + base, '-e', 'DEMO_SEED_ALLOWED=1', '-e', 'DELIVERY_API_URL=http://delivery:3110', '-e', 'DELIVERY_API_KEY=' + secret('DELIVERY_API_KEY'),
      '-e', 'DELIVERY_OPERATOR_PASSWORD=' + secret('DELIVERY_OPERATOR_PASSWORD'), ...(process.env.SHOWCASE_HISTORY ? ['-e', 'SHOWCASE_HISTORY=' + process.env.SHOWCASE_HISTORY] : []),
      'tools', 'node', '/scripts/seed_demo_showcase.cjs', '--apply', ...args);
  } finally { workers(1); }
}

async function up(full) {
  if (!existsSync(at('backend/dist/shared/src/migrate.js'))) throw Error('Chưa có backend/dist. Chạy: npm --prefix backend run build');
  const mine = (...args) => spawnSync('docker', [...args, '--filter', 'label=com.docker.compose.project=' + project], { encoding: 'utf8' }).stdout.trim();
  if (mine('ps', '-aq') || mine('volume', 'ls', '-q')) throw Error('Bản "' + project + '" đang có sẵn. Chạy "down" trước nếu không cần nữa.');
  for (const image of ['pbl6-pw-node:local', 'pbl6-pw-identity:local'])
    if (spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status !== 0)
      throw Error('Thiếu ảnh ' + image + '. scripts/run-playwright.mjs dựng ảnh này (có tải gói từ mạng).');
  writeFiles();
  docker('up', '-d', '--wait', '--pull', 'never', 'postgres', 'redis', 'rabbitmq', 'integration-money', 'delivery');
  docker('run', '--rm', '--pull', 'never', 'tools', 'node', 'dist/shared/src/migrate.js');
  docker('up', '-d', '--no-build', '--pull', 'never', 'm1', 'm2', 'm3', 'worker-m1', 'worker-m2', 'worker-m3', 'worker-refund', 'gateway');
  for (let i = 0; ; i++) {
    if (await fetch(base + '/api/v1/products?size=1').then((r) => r.ok, () => false)) break;
    if (i === 60) throw Error('Cổng chưa trả lời sau 60 giây. Xem: stack.mjs logs m1');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  // Bộ dữ liệu nào cũng tự tạo tài khoản, Shop, kho lấy hàng. Không chạy seed.js trước nó.
  if (full) seedFull();
  else docker('run', '--rm', '--pull', 'never', '-v', at('scripts') + ':/scripts:ro', '-v', at('data') + ':/data:ro',
    '-e', 'DEMO_PUBLIC_ORIGIN=' + base, '-e', 'DEMO_SEED_ALLOWED=1', 'tools', 'node', '/scripts/seed_demo_base_curated.cjs', '--apply');
  console.log('\nSẵn sàng: ' + base + (existsSync(at('artifacts/ui-dist/index.html')) ? '' : ' (chỉ có API; build trang vào artifacts/ui-dist rồi dựng lại để xem giao diện)'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === 'up') await up(rest[0] === 'full');
    else if (command === 'seed') seedFull(...rest);
    else if (command === 'logs') docker('logs', '--tail', '80', ...rest);
    else if (command === 'down') {
      if (existsSync(file('env'))) docker('--profile', '*', 'down', '--volumes', '--remove-orphans');
      rmSync(dir, { recursive: true, force: true });
      console.log('Đã xóa bản "' + project + '".');
    } else throw Error('Dùng: stack.mjs up [full] | seed --open | logs <dịch vụ> | down');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
