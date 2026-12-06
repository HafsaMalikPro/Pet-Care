#!/bin/zsh
# Production rehearsal on one machine. Never deploys anything.
#   ./rehearsal.sh up        infrastructure (Docker) + database + bucket
#   ./rehearsal.sh build     production builds of API/worker and web (web is built for the https origins below)
#   ./rehearsal.sh start     API, worker and web with NODE_ENV=production
#   ./rehearsal.sh reset     drop and recreate the database (test data only: demo seed + clean Redis and mailbox)
#   ./rehearsal.sh stop | down | env
# Secrets are generated once into ./.env (gitignored). Nothing here is a real credential.
set -e
HERE=${0:A:h}
ROOT=${HERE:h:h}
cd $HERE
mkdir -p .secrets logs

DB=${REHEARSAL_DB:-petcare_rehearsal}
API_PORT=4100 WEB_PORT=3100

gen() { openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48; }
if [ ! -f .env ]; then
  [ -n "$APP_DB_PASSWORD" ] || { echo "Set APP_DB_PASSWORD (password of the existing petcare_app role) for the first run"; exit 1; }
  VAPID=$(cd $ROOT/backend && node -e "const k=require('web-push').generateVAPIDKeys();console.log(k.publicKey+' '+k.privateKey)")
  cat > .env <<EOF
# Generated $(date -u +%FT%TZ) by rehearsal.sh. Local rehearsal secrets only.
APP_DB_PASSWORD=$APP_DB_PASSWORD
JWT_ACCESS_SECRET=$(gen)
STORAGE_SIGNING_SECRET=$(gen)
MFA_ENCRYPTION_KEY=$(openssl rand -base64 32)
DATA_ENCRYPTION_KEY=$(openssl rand -base64 48)
PUSH_ACK_SECRET=$(gen)
S3_ACCESS_KEY_ID=rehearsal$(openssl rand -hex 6)
S3_SECRET_ACCESS_KEY=$(gen)
VAPID_PUBLIC_KEY=${VAPID% *}
VAPID_PRIVATE_KEY=${VAPID#* }
DEMO_PASSWORD=Rehearsal-$(openssl rand -hex 6)-Aa1
EOF
  chmod 600 .env
fi
set -a; source ./.env; set +a

# Production configuration (backend/src/config/env.validation.ts enforces every rule at start-up).
export NODE_ENV=production PORT=$API_PORT TRUST_PROXY=1 LOG_LEVEL=${LOG_LEVEL:-info}
export APP_URL=https://app.petcare.localhost API_URL=https://api.petcare.localhost CORS_ORIGINS=https://app.petcare.localhost
export COOKIE_DOMAIN=.petcare.localhost COOKIE_SECURE=true
export DATABASE_URL="postgresql://petcare_app:${APP_DB_PASSWORD}@localhost:5432/${DB}?schema=public"
export REDIS_URL=redis://localhost:6379/5 QUEUE_PREFIX=petcare-rehearsal
export STORAGE_DRIVER=s3 S3_BUCKET=petcare S3_REGION=us-east-1 S3_ENDPOINT=https://s3.petcare.localhost S3_FORCE_PATH_STYLE=true
export EMAIL_DRIVER=smtp SMTP_URL=smtp://localhost:1025 EMAIL_FROM="PetCare <no-reply@petcare.localhost>"
export MALWARE_SCANNER=clamav CLAMAV_HOST=127.0.0.1 CLAMAV_PORT=3310
export VAPID_SUBJECT=mailto:ops@petcare.localhost
export NODE_EXTRA_CA_CERTS=$HERE/.secrets/caddy-root.crt

case "$1" in
  env) env | grep -E '^(NODE_ENV|APP_URL|API_URL|CORS_ORIGINS|COOKIE_|TRUST_PROXY|STORAGE_DRIVER|S3_BUCKET|S3_ENDPOINT|EMAIL_DRIVER|SMTP_URL|MALWARE_SCANNER|QUEUE_PREFIX)=' | sort ;;
  up)
    printf '{"identities":[{"name":"petcare","credentials":[{"accessKey":"%s","secretKey":"%s"}],"actions":["Admin","Read","Write","List","Tagging"]}]}' "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY" > .secrets/s3.json
    docker compose up -d --wait caddy s3 mailpit clamav
    docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .secrets/caddy-root.crt
    for i in $(seq 1 30); do docker compose exec -T s3 sh -c 'echo "s3.bucket.create -name petcare" | weed shell' 2>&1 | grep -qiE "created|exist" && break; sleep 2; done
    # Database: created and migrated by the schema owner; the API and worker connect as petcare_app (NOBYPASSRLS).
    if ! psql -h /tmp -lqt | cut -d'|' -f1 | grep -qw $DB; then
      createdb -h /tmp $DB
      psql -h /tmp -d $DB -qc "GRANT CONNECT ON DATABASE $DB TO petcare_app; GRANT USAGE ON SCHEMA public TO petcare_app;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO petcare_app;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO petcare_app;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO petcare_app;"
    fi
    (cd $ROOT/backend && DATABASE_URL="postgresql://$(whoami)@localhost:5432/$DB" npx prisma migrate deploy && DATABASE_URL="postgresql://$(whoami)@localhost:5432/$DB" SEED_DEMO=${SEED_DEMO:-false} npx tsx prisma/seed.ts | tail -1)
    redis-cli -n 5 ping >/dev/null
    echo "infrastructure up; database $DB migrated" ;;
  build)
    (cd $ROOT/backend && npm run build >/dev/null && echo "api/worker built")
    (cd $ROOT/frontend && NEXT_PUBLIC_API_URL=$API_URL NEXT_PUBLIC_SITE_URL=$APP_URL NEXT_PUBLIC_SOCKET_URL=$API_URL NEXT_PUBLIC_STORAGE_ORIGIN=$S3_ENDPOINT \
      API_INTERNAL_URL=$API_URL NEXT_PUBLIC_LEGAL_ENTITY="PetCare rehearsal" NEXT_PUBLIC_CONTACT_EMAIL=ops@petcare.localhost npx next build >$HERE/logs/web-build.log 2>&1 && echo "web built") ;;
  start)
    pkill -f "rehearsal-api" || true; pkill -f "rehearsal-worker" || true; pkill -f "next start -p $WEB_PORT" || true; sleep 1
    (cd $ROOT/backend && exec -a rehearsal-api node dist/main.js > $HERE/logs/api.log 2>&1 &)
    (cd $ROOT/backend && exec -a rehearsal-worker node dist/worker.js > $HERE/logs/worker.log 2>&1 &)
    (cd $ROOT/frontend && API_INTERNAL_URL=$API_URL nohup node_modules/.bin/next start -p $WEB_PORT > $HERE/logs/web.log 2>&1 &)
    for i in $(seq 1 60); do curl -sf https://api.petcare.localhost/api/v1/health/ready --cacert .secrets/caddy-root.crt >/dev/null && break; sleep 1; done
    curl -sf https://api.petcare.localhost/api/v1/health/ready --cacert .secrets/caddy-root.crt && echo || { echo "API not ready"; tail -20 logs/api.log; exit 1; } ;;
  reset)
    $0 stop
    dropdb -h /tmp --if-exists $DB; redis-cli -n 5 flushdb >/dev/null; curl -s -X DELETE http://localhost:8025/api/v1/messages >/dev/null
    $0 up | tail -1
    (cd $ROOT/backend && DATABASE_URL="postgresql://$(whoami)@localhost:5432/$DB" SEED_DEMO=true npx tsx prisma/seed.ts | tail -1 | cut -c1-40)
    $0 start ;;
  stop) pkill -f "rehearsal-api" || true; pkill -f "rehearsal-worker" || true; pkill -f "next start -p $WEB_PORT" || true ;;
  down) $0 stop; docker compose down ;;
  *) echo "usage: $0 up|build|start|reset|stop|down|env"; exit 1 ;;
esac
