#!/usr/bin/env bash
set -euo pipefail
revision=${1:?Missing package revision}
[[ $revision =~ ^[a-f0-9]{64}$ ]]
runtime="$HOME/pbl6-demo"
archive="$runtime/backend-update-$revision.tar.gz"
[[ $(sha256sum "$archive" | cut -d' ' -f1) == "$revision" ]]
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
exec 9>"$HOME/.pbl6-demo-backend-deploy.lock"
flock -w 60 9
tar -xzf "$archive" -C "$stage"
cd "$runtime"
base=(docker compose -p pbl6-demo --env-file infrastructure/.env -f infrastructure/compose.yaml)
cohort=(m1 m2 m3 delivery worker-m1 worker-m2 worker-m3 worker-refund)
image="pbl6-demo-node:$revision"
docker build --build-arg INSTALL_CHAT_MEDIA=1 --build-arg "SOURCE_REVISION=$revision" \
  --tag "$image" --file "$stage/backend/Dockerfile" "$stage"
expected=$(docker image inspect --format '{{.Id}}' "$image")
[[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") == "$revision" ]]
overlay="$runtime/.backend-current.json"
python3 - "$overlay" "$image" "${cohort[@]}" <<'PY'
import json,sys
path,image,*services=sys.argv[1:]
with open(path,'w') as out: json.dump({'services':{name:{'image':image} for name in services+['tools']}},out)
PY
compose=("${base[@]}" -f "$overlay")
# Stop every writer of these payment rules before migrations or new API traffic.
# A failure leaves ingress stopped for investigation; never roll back migrated data.
"${base[@]}" stop gateway "${cohort[@]}"
backup=$(mktemp -d "$runtime/backend-backup-XXXXXXXX")
for db in m1 m2 m3; do
  "${base[@]}" exec -T postgres pg_dump -U postgres -d "$db" -Fc --no-owner --no-acl > "$backup/$db.dump"
done
"${base[@]}" exec -T delivery-postgres pg_dump -U delivery -d delivery -Fc --no-owner --no-acl > "$backup/delivery.dump"
"${compose[@]}" run --rm --no-deps -T -e MIGRATE_SERVICES=M1,M2,M3 tools node dist/shared/src/migrate.js
"${compose[@]}" up -d --no-deps --no-build --pull never --force-recreate "${cohort[@]}"
for pair in m1:3101 m2:3102 m3:3103 delivery:3110; do
  service=${pair%:*}; port=${pair#*:}
  health=/health/ready
  if [[ $service == delivery ]]; then health=/health; fi
  ready=0
  for attempt in {1..30}; do
    if "${compose[@]}" exec -T "$service" node -e \
      "fetch('http://127.0.0.1:$port$health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"; then ready=1; break; fi
    sleep 1
  done
  [[ $ready == 1 ]]
done
for service in worker-m1 worker-m2 worker-m3 worker-refund; do
  ready=0
  for attempt in {1..30}; do
    if "${compose[@]}" logs --no-color "$service" | grep -Eq 'worker-ready|RECONCILIATION_READY'; then ready=1; break; fi
    sleep 1
  done
  [[ $ready == 1 ]]
done
for service in "${cohort[@]}"; do
  container=$("${compose[@]}" ps -q "$service")
  [[ -n $container ]]
  [[ $(docker inspect --format '{{.Image}}' "$container") == "$expected" ]]
  [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]]
  [[ $(docker inspect --format '{{.RestartCount}}' "$container") == 0 ]]
done
"${base[@]}" start gateway
curl -fsS --retry 5 --retry-all-errors --max-time 10 -o /dev/null 'https://demo.congnguyen.me/api/v1/products?size=1'
echo "BACKEND_DEPLOY_OK revision=$revision"
