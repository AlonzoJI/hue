// Fails when the browser build contains a secret key, a Gemini key or test data.
// Run after `npm run build`. Reports which rule matched and where, never the value.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';
if (!existsSync(DIST)) {
  console.error('No dist folder. Run npm run build first.');
  process.exit(1);
}

const files = [];
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path);
  }
};
walk(DIST);

// Values of server-only settings from every env file here, so the exact secret is looked for too.
const SERVER_ONLY = ['SUPABASE_SECRET_KEY', 'GEMINI_API_KEY', 'IP_HASH_SALT', 'VERCEL_OIDC_TOKEN', 'SUPABASE_SERVICE_ROLE_KEY'];
const secretValues = [];
for (const name of readdirSync('.').filter(file => file.startsWith('.env'))) {
  for (const line of readFileSync(name, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_]+)=["']?(.*?)["']?$/);
    if (match && SERVER_ONLY.includes(match[1]) && match[2].length >= 12) {
      secretValues.push({ label: `${match[1]} from ${name}`, value: match[2] });
    }
  }
}

const jwtRoles = text =>
  [...text.matchAll(/eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g)].flatMap(([, payload]) => {
    try {
      return [JSON.parse(Buffer.from(payload, 'base64url').toString()).role];
    } catch {
      return [];
    }
  });

const RULES = [
  { label: 'a Supabase secret key (sb_secret_)', test: text => /sb_secret_[A-Za-z0-9_-]{8,}/.test(text) },
  { label: 'a service_role key', test: text => jwtRoles(text).includes('service_role') },
  { label: 'a Google API key (AIza...)', test: text => /AIza[0-9A-Za-z_-]{30,}/.test(text) },
  { label: 'a server-only setting name', test: text => /SUPABASE_SECRET_KEY|IP_HASH_SALT|GEMINI_API_KEY/.test(text) },
  { label: 'test accounts (@hue.test)', test: text => text.includes('@hue.test') },
  { label: 'the fake Gemini', test: text => /HUE_FAKE_GEMINI|fakeGenAI|Pregunta de seguimiento|mi abuela cocinaba en la kitchen/.test(text) },
  { label: 'a local Supabase address', test: text => /127\.0\.0\.1:5432\d|localhost:5432\d/.test(text) },
  ...secretValues.map(({ label, value }) => ({ label: `the value of ${label}`, test: text => text.includes(value) })),
];

let problems = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const rule of RULES) {
    if (rule.test(text)) {
      console.error(`Found ${rule.label} in ${file}`);
      problems += 1;
    }
  }
}

if (problems > 0) {
  console.error(`check:build failed with ${problems} problem${problems === 1 ? '' : 's'}.`);
  process.exit(1);
}
console.log(`check:build passed: ${files.length} files, ${RULES.length} rules, ${secretValues.length} secret values checked.`);
