// Writes .env.development.local so `npm run dev` and the tests use the local Supabase in Docker.
// Vite reads this file before .env.local in development, so live values are never used while working locally.
// Usage: node scripts/local-env.mjs [output path]. Never prints a key.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const out = process.argv[2] ?? '.env.development.local';

const raw = execFileSync('npx', ['supabase', 'status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const status = Object.fromEntries(
  raw.split('\n')
    .map(line => line.match(/^([A-Z_]+)="?(.*?)"?$/))
    .filter(Boolean)
    .map(([, key, value]) => [key, value]),
);

const url = new URL(status.API_URL ?? '');
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
  console.error('Refusing to write: the Supabase status does not point at this machine.');
  process.exit(1);
}
for (const key of ['PUBLISHABLE_KEY', 'SECRET_KEY', 'MAILPIT_URL']) {
  if (!status[key]) {
    console.error(`Local Supabase did not report ${key}. Is it running? Try: npm run db:start`);
    process.exit(1);
  }
}

const lines = [
  '# Written by scripts/local-env.mjs. Local Docker values only. Delete this file to use .env.local again.',
  `VITE_SUPABASE_URL=${status.API_URL}`,
  `VITE_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}`,
  `SUPABASE_URL=${status.API_URL}`,
  `SUPABASE_SECRET_KEY=${status.SECRET_KEY}`,
  `IP_HASH_SALT=${randomBytes(32).toString('base64')}`,
  `MAILPIT_URL=${status.MAILPIT_URL}`,
  '# Gemini is replaced by a fake in local work. The real key in .env.local is blanked here.',
  'GEMINI_API_KEY=',
  'HUE_FAKE_GEMINI=1',
  '',
];
writeFileSync(out, lines.join('\n'), { mode: 0o600 });
console.log(`Wrote ${out} for the local Supabase at ${url.origin}.`);
