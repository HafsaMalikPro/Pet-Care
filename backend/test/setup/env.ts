import { readFileSync } from 'fs';
import { join } from 'path';

for (const line of readFileSync(join(__dirname, '../../.env.test'), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2];
}
