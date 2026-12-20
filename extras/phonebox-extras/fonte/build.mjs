// Builds phonebox-extras.exe into the folder given (or the one above): node build.mjs [folder]
// A copy of node.exe with the modules and the native helper inside. Only building needs Node.js 22 and the internet (npx).
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), out = resolve(process.argv[2] || join(here, '..')), tmp = mkdtempSync(join(tmpdir(), 'extras-'));
const at = (f) => join(tmp, f), npx = (line) => execSync('npx --yes ' + line, { cwd: here, stdio: ['ignore', 'ignore', 'inherit'] });
try {
  execFileSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', '/optimize', '/target:winexe', '/platform:x64',
    '/out:' + at('phonebox-native.exe'), join(here, 'native.cs'), join(here, 'mix.cs')], { stdio: 'inherit' });
  npx(`esbuild@0.25.12 main.mjs --bundle --platform=node --format=cjs --target=node22 --loader:.html=text "--outfile=${at('main.cjs')}" --log-level=warning`);
  writeFileSync(at('sea.json'), JSON.stringify({ main: at('main.cjs'), output: at('sea.blob'), disableExperimentalSEAWarning: true, assets: { 'phonebox-native.exe': at('phonebox-native.exe') } }));
  execFileSync(process.execPath, ['--experimental-sea-config', at('sea.json')], { stdio: ['ignore', 'ignore', 'inherit'] });
  let exe = readFileSync(process.execPath);
  const optional = exe.readUInt32LE(0x3c) + 24, signature = optional + 144;
  if (exe.readUInt16LE(optional) !== 0x20b) throw new Error('node.exe is not 64-bit');
  exe.writeUInt16LE(2, optional + 68); // a Windows program instead of a console one: no black window at every tap
  // Node's signature is for the unchanged file: take it out instead of leaving a broken one
  const start = exe.readUInt32LE(signature);
  exe.writeBigUInt64LE(0n, signature);
  if (start) exe = exe.subarray(0, start);
  writeFileSync(at('extras.exe'), exe);
  npx(`postject@1.0.0-alpha.6 "${at('extras.exe')}" NODE_SEA_BLOB "${at('sea.blob')}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'phonebox-extras.novo'), readFileSync(at('extras.exe')));
  renameSync(join(out, 'phonebox-extras.novo'), join(out, 'phonebox-extras.exe')); // fails, changing nothing, while it runs
  console.log('OK ' + join(out, 'phonebox-extras.exe'));
} finally { rmSync(tmp, { recursive: true, force: true }); }
