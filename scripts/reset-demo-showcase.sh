#!/usr/bin/env bash
# Thay toàn bộ dữ liệu của bản demo bằng bộ trong data/marketplace-showcase.cjs.
# Cơ sở dữ liệu cũ được đổi tên và giữ lại; hỏng giữa chừng thì tự đổi tên về như cũ.
# Thêm chữ open thì giữ nguyên dữ liệu, chỉ thêm đơn đang mở.
# Chỉ gọi qua scripts/reset-demo-showcase.ps1.
set -euo pipefail
stage=${1:?Thiếu thư mục gói}
origin=${DEMO_ORIGIN:-https://demo.congnguyen.me}
stamp=$(date -u +%Y%m%d%H%M%S)
if [[ -n ${RESET_COMPOSE:-} ]]; then read -ra compose <<<"$RESET_COMPOSE"
else
  exec 9>"$HOME/.pbl6-demo-backend-deploy.lock"
  flock -w 60 9
  cd "$HOME/pbl6-demo"
  compose=(docker compose -p pbl6-demo --env-file infrastructure/.env -f infrastructure/compose.yaml -f .backend-current.json)
fi
writers=(m1 m2 m3 delivery worker-m1 worker-m2 worker-m3 worker-refund)
pg() { "${compose[@]}" exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 -Atq "$@"; }
carrier() { "${compose[@]}" exec -T delivery-postgres psql -U delivery -v ON_ERROR_STOP=1 -Atq "$@"; }

# Chỉ chạy trên bản demo đang dùng tài khoản mẫu.
mode=$("${compose[@]}" exec -T m3 sh -c 'printf "%s|%s" "${NODE_ENV:-}" "${DEMO_LOGIN_ENABLED:-0}"')
[[ $mode != production* && $mode == *'|1' ]] || { echo 'Đây không phải bản demo. Dừng lại.' >&2; exit 1; }
outsiders=$(pg -d m3 -c "SELECT count(*) FROM \"user\" WHERE email NOT LIKE '%@pbl6.test'")
[[ $outsiders == 0 ]] || { echo "Có $outsiders tài khoản không phải tài khoản mẫu. Dừng lại." >&2; exit 1; }

seed() {
  # Khóa của dịch vụ giao nhận lấy từ chính container đang chạy, không in ra và không ghi vào tệp.
  DELIVERY_API_KEY=$("${compose[@]}" exec -T delivery printenv DELIVERY_API_KEY)
  DELIVERY_OPERATOR_PASSWORD=$("${compose[@]}" exec -T delivery printenv DELIVERY_OPERATOR_PASSWORD)
  export DELIVERY_API_KEY DELIVERY_OPERATOR_PASSWORD
  "${compose[@]}" run --rm --no-deps -T -v "$stage/scripts:/scripts:ro" -v "$stage/data:/data:ro" -v "$stage/frontend/public/catalog:/catalog:ro" \
    -e DEMO_SEED_ALLOWED=1 -e "DEMO_PUBLIC_ORIGIN=$origin" -e DELIVERY_API_URL=http://delivery:3110 -e DELIVERY_API_KEY -e DELIVERY_OPERATOR_PASSWORD \
    tools node /scripts/seed_demo_showcase.cjs --apply "$@"
}
workers() { "${compose[@]}" up -d --no-deps --no-build --pull never --scale "worker-m2=$1" worker-m2; }

if [[ ${2:-} == open ]]; then
  trap 'workers 1' EXIT
  workers 4
  seed --open
  echo 'RESET_OK open'
  exit 0
fi

renamed=()
restore() {
  code=$?
  trap - EXIT
  [[ $code == 0 ]] && exit 0
  echo 'Chưa thay được dữ liệu. Đang trả lại dữ liệu cũ.' >&2
  "${compose[@]}" stop gateway "${writers[@]}" || true
  for db in "${renamed[@]}"; do
    if [[ $db == delivery ]]; then
      carrier -d postgres -c 'DROP DATABASE IF EXISTS delivery WITH (FORCE)' -c "ALTER DATABASE delivery_$stamp RENAME TO delivery"
    else pg -d postgres -c "DROP DATABASE IF EXISTS $db WITH (FORCE)" -c "ALTER DATABASE ${db}_$stamp RENAME TO $db"; fi
  done
  "${compose[@]}" up -d --no-deps --no-build --pull never --scale worker-m2=1 "${writers[@]}"
  "${compose[@]}" start gateway
  exit "$code"
}
trap restore EXIT

"${compose[@]}" stop gateway "${writers[@]}"
for db in m1 m2 m3; do
  pg -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$db'" >/dev/null
  pg -d postgres -c "ALTER DATABASE $db RENAME TO ${db}_$stamp"
  renamed+=("$db")
  pg -d postgres -c "CREATE DATABASE $db OWNER $db" -c "REVOKE CONNECT ON DATABASE $db FROM PUBLIC" -c "GRANT CONNECT ON DATABASE $db TO $db"
  pg -d "$db" -c 'CREATE EXTENSION IF NOT EXISTS pgcrypto' -c 'CREATE EXTENSION IF NOT EXISTS vector'
done
carrier -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='delivery'" >/dev/null
carrier -d postgres -c "ALTER DATABASE delivery RENAME TO delivery_$stamp"
renamed+=(delivery)
carrier -d postgres -c 'CREATE DATABASE delivery'
echo "Dữ liệu cũ giữ ở các cơ sở dữ liệu có đuôi _$stamp."

"${compose[@]}" run --rm --no-deps -T -e MIGRATE_SERVICES=M1,M2,M3 tools node dist/shared/src/migrate.js
"${compose[@]}" up -d --no-deps --no-build --pull never --scale worker-m2=4 "${writers[@]}"
for pair in m1:3101 m2:3102 m3:3103 delivery:3110; do
  service=${pair%:*}; health=/health/ready; [[ $service != delivery ]] || health=/health
  for ((n = 0; ; n++)); do
    "${compose[@]}" exec -T "$service" node -e "fetch('http://127.0.0.1:${pair#*:}$health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && break
    ((n < 40)) || { echo "$service chưa sẵn sàng" >&2; exit 1; }
    sleep 1
  done
done

seed

workers 1
# Bảy nút đăng nhập nhanh phải còn dùng được.
for account in customerA customerB ownerA ownerB staffA staffB admin; do
  "${compose[@]}" exec -T m3 node -e "fetch('http://127.0.0.1:3103/api/v1/auth/demo-login',{method:'POST',headers:{'Content-Type':'application/json',Origin:process.env.WEB_ORIGIN},body:JSON.stringify({account:'$account'})}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" \
    || { echo "Không đăng nhập nhanh được: $account" >&2; exit 1; }
done
"${compose[@]}" start gateway
curl -fsS --retry 5 --retry-all-errors --max-time 10 -o /dev/null "$origin/api/v1/products?size=1"
echo "RESET_OK old=$stamp"
