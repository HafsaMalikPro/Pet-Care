import { readFileSync } from 'fs';
import { join } from 'path';

for (const line of readFileSync(join(__dirname, '../../.env.test'), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2];
}

// RLS verification (docs/RLS.md): run the suite as the NOSUPERUSER NOBYPASSRLS runtime role, as production does.
// Migrations (global setup) still run as the owner from .env.test.
if (process.env.TEST_RUNTIME_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_RUNTIME_DATABASE_URL;
