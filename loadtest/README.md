# Local load test (k6)

Read-mostly owner workload with think time; results and their limits are in `docs/LOAD_TEST_RESULTS.md`.
Never point this at production: `setup.js` refuses any database whose URL does not contain `petcare_load`.

```bash
createdb petcare_load
cd backend && DATABASE_URL=postgresql://localhost:5432/petcare_load npx prisma migrate deploy \
  && DATABASE_URL=postgresql://localhost:5432/petcare_load SEED_DEMO=true npx tsx prisma/seed.ts && cd ..
DATABASE_URL=postgresql://localhost:5432/petcare_load node loadtest/setup.js 1000   # synthetic owners + tokens.json
# API under test (one or more instances); the per-IP ceiling is raised only because k6 sends from a single IP
cd backend && PORT=4100 DATABASE_URL=postgresql://localhost:5432/petcare_load REDIS_URL=redis://localhost:6379/3 \
  QUEUE_PREFIX=petcare-load LOG_LEVEL=warn LOG_PRETTY=false RATE_LIMIT_IP_PER_MINUTE=1000000 node dist.nosync/main.js
cd loadtest && ./sample.sh res-250.csv & k6 run -e VUS=250 -e HOLD=60s --summary-export summary-250.json petcare.k6.js
# several instances: -e BASES=http://localhost:4100/api/v1,http://localhost:4101/api/v1
```
Thresholds: failures < 1 %, read p95 < 500 ms, p99 < 1 s, and **zero cross-user leaks** (every `/pets` response must contain
only the caller's own pet).
