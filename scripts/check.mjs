// Repo sanity check, run in CI on every push and pull request.
// Fails when versions disagree or when a secret-looking file is tracked.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const fail = [];
const sandbox = { self: {} };
vm.runInNewContext(readFileSync('public/js/version.js', 'utf8'), sandbox);
const { FOLIO_VERSION: version, FOLIO_RELEASES: releases } = sandbox.self;

if (!/^\d+\.\d+\.\d+$/.test(version || '')) fail.push(`version.js: bad FOLIO_VERSION "${version}"`);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
if (pkg.version !== version) fail.push(`package.json version ${pkg.version} ≠ version.js ${version}`);
for (const r of releases || []) if (!r.version || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) fail.push(`version.js: release entry needs version and YYYY-MM-DD date`);

for (const f of ['firebase.json', 'capacitor.config.json', 'public/manifest.webmanifest']) {
  try { JSON.parse(readFileSync(f, 'utf8')); } catch (e) { fail.push(`${f}: ${e.message}`); }
}

const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n');
const secret = /(\.jks|\.keystore|\.p12|\.pem|\.key|\.env(\..*)?|service-account.*\.json|credentials\.json|google-services\.json|keystore\.properties)$/i;
for (const f of tracked) if (secret.test(f)) fail.push(`secret-looking file is tracked: ${f}`);

if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== `v${version}`)
  fail.push(`tag ${process.env.GITHUB_REF_NAME} ≠ v${version} in version.js`);

if (fail.length) { console.error(fail.map(x => '✗ ' + x).join('\n')); process.exit(1); }
const [a, b, c] = version.split('.').map(Number);
console.log(`✓ FolioPlayer v${version} (versionCode ${a * 10000 + b * 100 + c})`);
