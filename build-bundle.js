const esbuild = require('esbuild');
const JavaScriptObfuscator = require('javascript-obfuscator');
const fs = require('fs');
const path = require('path');

const VENDOR_ASSETS = [
  ['node_modules/three/build/three.min.js', 'three.min.js'],
  ['node_modules/vanta/dist/vanta.net.min.js', 'vanta.net.min.js'],
  ['node_modules/vanta/dist/vanta.waves.min.js', 'vanta.waves.min.js'],
  ['node_modules/lottie-web/build/player/lottie_light.min.js', 'lottie_light.min.js'],
  ['node_modules/rough-notation/lib/rough-notation.iife.js', 'rough-notation.iife.js']
];

function copyVendorAssets() {
  const vendorDir = path.join(__dirname, 'dist', 'vendor');
  fs.mkdirSync(vendorDir, { recursive: true });

  for (const [srcRel, destName] of VENDOR_ASSETS) {
    const srcPath = path.join(__dirname, srcRel);
    const destPath = path.join(vendorDir, destName);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Vendor asset not found: ${srcPath}`);
    }
    fs.copyFileSync(srcPath, destPath);
  }
  console.log(`[+] Copied ${VENDOR_ASSETS.length} vendor assets to ${vendorDir}`);
}

async function build() {
  console.log('[1/3] Copying visual vendor assets (Three, Vanta, Lottie, Rough Notation)...');
  copyVendorAssets();

  console.log('[2/3] Bundling with esbuild...');
  const result = await esbuild.build({
    entryPoints: ['src/js/app.js'],
    bundle: true,
    minify: true,
    format: 'esm',
    external: ['https://*'],
    write: false
  });

  const bundledCode = result.outputFiles[0].text;
  console.log(`[+] Bundle size: ${(bundledCode.length / 1024).toFixed(1)} KB`);

  console.log('[3/3] Obfuscating code with javascript-obfuscator...');
  const obfuscated = JavaScriptObfuscator.obfuscate(bundledCode, {
    compact: true,
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    selfDefending: false,
    debugProtection: true,
    debugProtectionInterval: 2000,
    disableConsoleOutput: true,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 0.85,
    splitStrings: true,
    splitStringsChunkLength: 8,
    transformObjectKeys: true
  });

  const finalCode = obfuscated.getObfuscatedCode();
  const outPath = path.join(__dirname, 'dist', 'app.min.js');
  fs.writeFileSync(outPath, finalCode, 'utf8');

  console.log(`[+] Obfuscated bundle saved to ${outPath}`);
  console.log(`[+] Final size: ${(finalCode.length / 1024).toFixed(1)} KB`);
}

build().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
