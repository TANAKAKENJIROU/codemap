const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico').default;

async function main() {
  const root = path.resolve(__dirname, '..');
  const pngPath = path.join(root, 'assets', 'icon.png');
  const icoPath = path.join(root, 'assets', 'icon.ico');

  if (!fs.existsSync(pngPath)) {
    throw new Error(`Missing source icon: ${pngPath}`);
  }

  const pngStat = fs.statSync(pngPath);
  const icoStat = fs.existsSync(icoPath) ? fs.statSync(icoPath) : null;
  if (icoStat && icoStat.mtimeMs >= pngStat.mtimeMs) {
    console.log('icon.ico is already up to date');
    return;
  }

  const buffer = await pngToIco(pngPath);
  fs.writeFileSync(icoPath, buffer);
  console.log(`Generated ${path.relative(root, icoPath)} from assets/icon.png`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
