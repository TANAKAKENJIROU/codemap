/**
 * Build release artifacts for the current platform.
 * Windows: always built on win32/linux.
 * macOS: only built when running on darwin (Apple requires native tooling for DMG).
 */
const { execSync } = require('child_process');

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', shell: true });
}

run('npm run build');
run('electron-builder --win');

if (process.platform === 'darwin') {
  run('electron-builder --mac');
} else {
  console.warn('\nbuild-release: skip mac build on this OS (run `npm run dist:mac` on a Mac).');
  console.warn('build-release: HUONG-DAN-CAI-DAT-MAC.md is still shipped in release/ for Mac users.');
}

run('node scripts/clean-release.cjs');
