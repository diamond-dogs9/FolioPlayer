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

// Release tags: v1.0.2, v1.0.2-2 for a second build of the same version, or v1.0.2-nightly.3 for an Android test build
const tag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : '';
const tm = tag.match(/^v(\d+\.\d+\.\d+)(?:-(\d{1,2})|-nightly\.(\d{1,2}))?$/);
if (tag && (!tm || tm[1] !== version)) fail.push(`tag ${tag} does not match v${version} (or v${version}-N, v${version}-nightly.N) in version.js`);
if (tm?.[3] && (+tm[3] < 1 || +tm[3] > 59)) fail.push(`nightly number must be 1 to 59`);

if (fail.length) { console.error(fail.map(x => '✗ ' + x).join('\n')); process.exit(1); }
const [a, b, c] = version.split('.').map(Number);
const base = (a * 10000 + b * 100 + c) * 100;
// a nightly sits just below the release it leads to, so the release installs over it
const code = tm?.[3] ? base - 60 + +tm[3] : base + (tm?.[2] ? +tm[2] : 1);
console.log(`✓ FolioPlayer v${version}${tm?.[3] ? ` nightly ${tm[3]}` : ` build ${tm?.[2] ? +tm[2] : 1}`} (versionCode ${code})`);
