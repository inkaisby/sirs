const esbuild = require('esbuild');
const JavaScriptObfuscator = require('javascript-obfuscator');
const fs = require('fs');
const path = require('path');

async function build() {
  console.log('[1/2] Bundling with esbuild...');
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

  console.log('[2/2] Obfuscating code with javascript-obfuscator...');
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
