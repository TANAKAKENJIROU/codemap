/**
 * Post-build cleanup for Windows release artifacts.
 * Keeps only the two ship EXEs for the current package.json version:
 *   release/CodeMap.<version>.exe
 *   release/CodeMap.Setup.<version>.exe
 * Removes win-unpacked, blockmaps, latest.yml, builder-debug, old versions,
 * and electron-builder spaced-name duplicates.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const releaseDir = path.join(root, 'release');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;

const keepNames = new Set([
  `CodeMap.${version}.exe`,
  `CodeMap.Setup.${version}.exe`,
]);

function rm(target) {
  if (!fs.existsSync(target)) return;
  try {
    fs.rmSync(target, { recursive: true, force: true });
    console.log('  removed:', path.relative(root, target));
  } catch (err) {
    const code = err && err.code;
    if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
      console.warn('  skipped (in use):', path.relative(root, target));
      return;
    }
    throw err;
  }
}

function ensureDottedExe(spacedName, dottedName) {
  const spaced = path.join(releaseDir, spacedName);
  const dotted = path.join(releaseDir, dottedName);
  if (!fs.existsSync(spaced)) return;
  if (fs.existsSync(dotted)) {
    // Prefer keeping dotted; drop spaced duplicate
    rm(spaced);
    return;
  }
  fs.renameSync(spaced, dotted);
  console.log('  renamed:', spacedName, '->', dottedName);
}

if (!fs.existsSync(releaseDir)) {
  console.log('clean:release ? no release/ folder');
  process.exit(0);
}

console.log(`clean:release ? keep CodeMap.${version}.exe + CodeMap.Setup.${version}.exe`);

// Normalize electron-builder default names (spaces) to dotted ship names
ensureDottedExe(`CodeMap ${version}.exe`, `CodeMap.${version}.exe`);
ensureDottedExe(`CodeMap Setup ${version}.exe`, `CodeMap.Setup.${version}.exe`);

for (const name of fs.readdirSync(releaseDir)) {
  if (keepNames.has(name)) continue;
  rm(path.join(releaseDir, name));
}

// Also drop local unpack / temp deploy dirs at repo root
rm(path.join(root, 'release-local'));

for (const name of fs.readdirSync(root)) {
  if (/^release-.*\.tmp$/i.test(name)) rm(path.join(root, name));
}

console.log('clean:release ? done');
for (const name of keepNames) {
  const p = path.join(releaseDir, name);
  if (fs.existsSync(p)) {
    const mb = (fs.statSync(p).size / (1024 * 1024)).toFixed(1);
    console.log(`  keep: ${name} (${mb} MB)`);
  } else {
    console.warn(`  missing: ${name}`);
  }
}
