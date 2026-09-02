/**
 * Post-build cleanup for release artifacts.
 * Keeps ship files for the current package.json version:
 *   Windows: CodeMap.<version>.exe, CodeMap.Setup.<version>.exe
 *   macOS:   CodeMap.<version>-mac.dmg, CodeMap.<version>-mac.zip
 *   Docs:    HUONG-DAN-CAI-DAT-MAC.md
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
  `CodeMap.${version}-mac.dmg`,
  `CodeMap.${version}-mac.zip`,
  'HUONG-DAN-CAI-DAT-MAC.md',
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

function ensureRenamed(fromNames, toName) {
  const dest = path.join(releaseDir, toName);
  for (const fromName of fromNames) {
    const src = path.join(releaseDir, fromName);
    if (!fs.existsSync(src)) continue;
    if (fs.existsSync(dest) && path.basename(src) !== toName) {
      rm(src);
      continue;
    }
    if (path.basename(src) !== toName) {
      fs.renameSync(src, dest);
      console.log('  renamed:', fromName, '->', toName);
    }
    return;
  }
}

if (!fs.existsSync(releaseDir)) {
  fs.mkdirSync(releaseDir, { recursive: true });
}

console.log(`clean:release - keep CodeMap.${version} win + mac ship files`);

const macGuideSrc = path.join(root, 'docs', 'HUONG-DAN-CAI-DAT-MAC.md');
const macGuideDest = path.join(releaseDir, 'HUONG-DAN-CAI-DAT-MAC.md');
if (fs.existsSync(macGuideSrc)) {
  fs.copyFileSync(macGuideSrc, macGuideDest);
  console.log('  copied: docs/HUONG-DAN-CAI-DAT-MAC.md -> release/');
}

// Windows: normalize spaced names from electron-builder
ensureRenamed([`CodeMap ${version}.exe`], `CodeMap.${version}.exe`);
ensureRenamed([`CodeMap Setup ${version}.exe`], `CodeMap.Setup.${version}.exe`);

// macOS: normalize default electron-builder names to dotted ship names
ensureRenamed(
  [`CodeMap-${version}.dmg`, `CodeMap ${version}.dmg`, `CodeMap-${version}-mac.dmg`],
  `CodeMap.${version}-mac.dmg`,
);
ensureRenamed(
  [`CodeMap-${version}-mac.zip`, `CodeMap-${version}.zip`, `CodeMap ${version}-mac.zip`],
  `CodeMap.${version}-mac.zip`,
);

for (const name of fs.readdirSync(releaseDir)) {
  if (keepNames.has(name)) continue;
  rm(path.join(releaseDir, name));
}

rm(path.join(root, 'release-local'));
for (const name of fs.readdirSync(root)) {
  if (/^release-.*\.tmp$/i.test(name)) rm(path.join(root, name));
}

console.log('clean:release - done');
for (const name of keepNames) {
  const p = path.join(releaseDir, name);
  if (fs.existsSync(p)) {
    const mb = (fs.statSync(p).size / (1024 * 1024)).toFixed(1);
    console.log(`  keep: ${name} (${mb} MB)`);
  } else if (name.endsWith('.md')) {
    console.warn(`  missing: ${name}`);
  }
}
