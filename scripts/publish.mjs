#!/usr/bin/env node
// Publish the @flowtty/* packages.
//
// In the repo every package's `exports` point at `src/*.ts`, so the workspace
// runs straight off source. A published package must point at `dist/` instead.
// This script flips `exports` for the duration of the publish and ALWAYS puts
// the source form back (try/finally, plus SIGINT), so a failed or interrupted
// publish never leaves the tree in the published shape.
//
//   node scripts/publish.mjs --otp 123456              publish under `latest`, then tag `alpha` — one
//                                                      run; asks for a fresh code if the OTP expires
//   node scripts/publish.mjs --otp 123456 --compose    publish the *-compose fallback line instead
//   node scripts/publish.mjs --dry-run [--compose]     print the name/version map; write nothing
//
// Never publish both lines at one version: `@flowtty/compose` has no suffix in
// either line, so the two goals would collide on `@flowtty/compose@N`.
//
// Versions are NOT bumped here — bump, commit, then run this. Packages whose
// version is already on the registry are skipped, so a partial run can be re-run.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

// Dependency order: a package is published after everything it depends on.
// `compose` rides the normal line; under `--compose` it keeps its name and its
// dependencies gain the fallback suffix.
const PACKAGES = ['core', 'tty-backend', 'react', 'inline-tty-backend', 'compose'];
const DEP_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const root = fileURLToPath(new URL('..', import.meta.url));

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const composeMode = args.includes('--compose');
const otpAt = args.indexOf('--otp');
const otp = otpAt >= 0 ? args[otpAt + 1] : process.env.NPM_OTP;

const manifestPath = (p) => `${root}packages/${p}/package.json`;
const run = (cmd, argv, cwd = root) => execFileSync(cmd, argv, { cwd, stdio: 'inherit' });

// src/x.ts → dist/x.js (dist/x.d.ts under a "types" key), recursively.
const flip = (value, key) => (typeof value === 'string'
  ? value.replace('./src/', './dist/').replace(/\.ts$/, key === 'types' ? '.d.ts' : '.js')
  : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, flip(v, k)])));
const targets = (value) => (typeof value === 'string' ? [value] : Object.values(value).flatMap(targets));

// The fallback delivery: every published name and every internal dependency
// gains the `-compose` suffix, so no `@flowtty/*` range reaches the line. A name
// already in the family keeps it — the `compose` package itself (the unscoped
// name is `compose`, not `compose-compose`) and anything ending `-compose` — so
// running the transform twice is the same as running it once, and the reverse
// transform is what migration back runs.
const composeName = (name) => {
  const slash = name.lastIndexOf('/');
  const base = slash === -1 ? name : name.slice(slash + 1);
  if (base === 'compose' || base.endsWith('-compose')) return name;
  return `${name}-compose`;
};
const publishedName = (name) => (composeMode ? composeName(name) : name);
const isInternal = (name) => name.startsWith('@flowtty/');

// The form a manifest has on the registry. npm's `*` does not match a
// prerelease, so every internal dependency is pinned to the exact alpha being
// published — the shape the packages already use in the dev tree too. In
// `--compose` mode the dependency names carry the fallback suffix.
const publishManifest = (source, versions) => {
  const manifest = structuredClone(source);
  manifest.name = publishedName(manifest.name);
  const deps = [];
  for (const section of DEP_SECTIONS) {
    if (manifest[section] === undefined) continue;
    const next = {};
    for (const [dep, spec] of Object.entries(manifest[section])) {
      if (!isInternal(dep)) {
        next[dep] = spec;
        continue;
      }
      const version = versions.get(dep);
      if (version === undefined) {
        throw new Error(`${source.name}: internal dependency ${dep} is not a published package`);
      }
      const name = publishedName(dep);
      next[name] = version;
      deps.push({ section, name, version });
    }
    manifest[section] = next;
  }
  return { manifest, deps };
};

const readVersions = () => new Map(PACKAGES.map((p) => {
  const manifest = JSON.parse(readFileSync(manifestPath(p), 'utf8'));
  return [manifest.name, manifest.version];
}));

// The fallback line is a mirror: every suffixed package shares the one
// `1.0.0-alpha.N` the normal line is publishing, so a consumer cannot read two
// different bases in one install. The release process already bumps in lockstep;
// this is the assertion that it happened.
const assertMirrored = (versions) => {
  if (!composeMode) return;
  const first = versions.values().next().value;
  for (const [name, version] of versions) {
    if (version !== first || !/^1\.0\.0-alpha\.\d+$/.test(version)) {
      console.error(`publish: --compose needs every package on the same 1.0.0-alpha.N (${name}@${version} is not ${first}) — bump in lockstep first`);
      process.exit(1);
    }
  }
};

async function isPublished(name, version) {
  const res = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}/${version}`);
  return res.ok;
}

// A dry run is a preview of the transform, not a rehearsed publish: it prints
// what each package would be called and what its internal dependencies would
// pin to, then leaves every file untouched.
if (dryRun) {
  const versions = readVersions();
  assertMirrored(versions);
  console.log(`== dry run${composeMode ? ' (--compose fallback)' : ''}: nothing is written`);
  for (const p of PACKAGES) {
    const source = JSON.parse(readFileSync(manifestPath(p), 'utf8'));
    const { manifest, deps } = publishManifest(source, versions);
    const renamed = manifest.name === source.name ? '' : `  (from ${source.name})`;
    console.log(`   ${manifest.name}@${manifest.version}${renamed}`);
    for (const dep of deps) console.log(`     ${dep.section}: ${dep.name}@${dep.version}`);
  }
  process.exit(0);
}

// The source form of each manifest, and the flipped form this run wrote in its
// place. `restore` puts the source form back ONLY where the file still holds
// what this run wrote: a run that sat on a prompt while another one bumped the
// versions and published must not overwrite that bump when it finally dies.
const originals = new Map();
const flipped = new Map();
const restore = () => {
  for (const [file, text] of originals) {
    let current;
    try { current = readFileSync(file, 'utf8'); } catch { continue; }
    if (current === flipped.get(file)) writeFileSync(file, text);
    else if (current !== text) console.error(`!! ${file} changed under this run — left as it is`);
  }
  originals.clear();
  flipped.clear();
};
process.on('SIGINT', () => { restore(); process.exit(130); });

let who;
try {
  who = execFileSync('npm', ['whoami'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
  console.error('publish: not logged in to npm — run "npm login" first');
  process.exit(1);
}
console.log(`== publishing as ${who}`);

if (!otp) {
  console.error('An OTP is required: --otp <code> (or NPM_OTP). Use --dry-run to preview.');
  process.exit(1);
}

try {
  run('npm', ['run', 'build']);

  const versions = readVersions();
  assertMirrored(versions);
  for (const p of PACKAGES) {
    const file = manifestPath(p);
    const text = readFileSync(file, 'utf8');
    const { manifest } = publishManifest(JSON.parse(text), versions);
    originals.set(file, text);
    manifest.exports = flip(manifest.exports);
    for (const t of targets(manifest.exports)) {
      if (!existsSync(`${root}packages/${p}/${t}`)) throw new Error(`${manifest.name}: exports target ${t} was not built`);
    }
    const flippedText = `${JSON.stringify(manifest, null, 2)}\n`;
    flipped.set(file, flippedText);
    writeFileSync(file, flippedText);
  }

  const published = [];
  for (const p of PACKAGES) {
    const { name, version } = JSON.parse(readFileSync(manifestPath(p), 'utf8'));
    if (await isPublished(name, version)) {
      console.log(`== ${name}@${version} is already on the registry — skipping`);
      published.push([name, version]);
      continue;
    }
    console.log(`== publishing ${name}@${version}`);
    // --ignore-scripts: the build already ran once for the whole workspace.
    run('npm', ['publish', '--tag', 'latest', '--access', 'public', '--ignore-scripts', `--otp=${otp}`], `${root}packages/${p}`);
    published.push([name, version]);
  }

  // A second registry write per package. The publish OTP usually still works;
  // when it has expired, ask for a fresh one (in a terminal) and carry on, so a
  // release is one run. Without a terminal, print the commands instead.
  let tagOtp = otp;
  for (const [name, version] of published) {
    const spec = `${name}@${version}`;
    for (let attempt = 0; ; attempt++) {
      try {
        run('npm', ['dist-tag', 'add', spec, 'alpha', `--otp=${tagOtp}`]);
        break;
      } catch {
        if (attempt >= 2 || !process.stdin.isTTY) {
          console.error(`!! could not tag ${spec} as alpha — run: npm dist-tag add ${spec} alpha --otp=<code>`);
          break;
        }
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        tagOtp = (await rl.question(`OTP expired? Enter a fresh code to tag ${spec} as alpha: `)).trim();
        rl.close();
      }
    }
  }
  console.log('== all published');
} finally {
  restore();
}
