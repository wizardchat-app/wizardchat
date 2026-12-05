import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';

const readJson = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf-8'));
const packageJson = readJson('./package.json');
// One version for the whole repo, in the root package.json, with the build number CI adds to it
const rootPackage = readJson('../../package.json');
const appVersion: string = rootPackage.version;
const appBuild: number =
  rootPackage.buildNumber ??
  appVersion.split('.').reduce((sum: number, part: string) => sum * 100 + Number(part), 0) * 100;

// Emits version.txt so the running app can notice a new deployment
function versionFilePlugin(): Plugin {
  return {
    name: 'version-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.txt', source: String(appBuild) });
    },
  };
}

// The shared sounds (packages/sounds/raw) at /assets/sounds/<name>.wav: served in dev, copied into builds
const soundsDir = fileURLToPath(new URL('../../packages/sounds/raw/', import.meta.url));
function soundsPlugin(): Plugin {
  return {
    name: 'shared-sounds',
    configureServer(server) {
      server.middlewares.use('/assets/sounds', (req, res, next) => {
        const file = join(soundsDir, basename(decodeURIComponent((req.url ?? '').split('?')[0])));
        if (!file.endsWith('.wav') || !existsSync(file)) return next();
        res.setHeader('Content-Type', 'audio/wav');
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const file of readdirSync(soundsDir).filter((name) => name.endsWith('.wav'))) {
        this.emitFile({
          type: 'asset',
          fileName: `assets/sounds/${file}`,
          source: readFileSync(join(soundsDir, file)),
        });
      }
    },
  };
}

// The enhanced noise filter (crates/denoise as wasm, and its AudioWorklet) at /assets/denoise/
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const denoiseFiles: Record<string, string> = {
  'denoise.wasm': join(
    process.env.CARGO_TARGET_DIR ?? join(repoRoot, 'target'),
    'wasm32-unknown-unknown/release/wizardchat_denoise.wasm'
  ),
  'worklet.js': fileURLToPath(new URL('./src/call/denoise/worklet.js', import.meta.url)),
};
function denoisePlugin(): Plugin {
  let serve = false;
  return {
    name: 'denoise',
    configResolved(config) {
      serve = config.command === 'serve';
    },
    buildStart() {
      const args = ['build', '-q', '-p', 'wizardchat-denoise', '--release'];
      const result = spawnSync('cargo', [...args, '--target', 'wasm32-unknown-unknown'], {
        cwd: repoRoot,
        stdio: 'inherit',
      });
      if (result.status === 0) return;
      if (serve) this.warn('crates/denoise did not build, so the enhanced noise filter is off');
      else this.error('crates/denoise did not build (rustup target add wasm32-unknown-unknown?)');
    },
    configureServer(server) {
      server.middlewares.use('/assets/denoise', (req, res, next) => {
        const name = basename(decodeURIComponent((req.url ?? '').split('?')[0]));
        const file = denoiseFiles[name];
        if (!file || !existsSync(file)) return next();
        res.setHeader(
          'Content-Type',
          name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'
        );
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [name, file] of Object.entries(denoiseFiles)) {
        this.emitFile({
          type: 'asset',
          fileName: `assets/denoise/${name}`,
          source: readFileSync(file),
        });
      }
    },
  };
}

// livekit-client encrypts data packets without stamping their encryption type, so the other
// LiveKit SDKs (and itself) report them as unencrypted and our encrypted calls drop them
const LIVEKIT_ENCRYPTED_PACKET = /new EncryptedPacket\(\{(\s*)encryptedValue:/;
function livekitDataEncryptionPlugin(): Plugin {
  return {
    name: 'livekit-data-encryption-type',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('livekit-client/dist/livekit-client.esm.mjs')) return;
      if (!LIVEKIT_ENCRYPTED_PACKET.test(code))
        throw new Error(
          'livekit-client changed, check livekitDataEncryptionPlugin in vite.config.ts'
        );
      return code.replace(
        LIVEKIT_ENCRYPTED_PACKET,
        'new EncryptedPacket({$1encryptionType: Encryption_Type.GCM,$1encryptedValue:'
      );
    },
  };
}

const corePkg = fileURLToPath(new URL('../../crates/wasm/pkg/', import.meta.url));
export default defineConfig(({ mode }) => {
  // The desktop app runs the core natively in Tauri and talks to it over IPC
  const desktop = mode === 'desktop';
  return {
    plugins: [
      react(),
      vanillaExtractPlugin(),
      versionFilePlugin(),
      soundsPlugin(),
      denoisePlugin(),
      livekitDataEncryptionPlugin(),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // The generated core API, over Tauri IPC on desktop or the wasm build (`npm run core:web`)
        '@wizardchat/core': fileURLToPath(
          new URL(desktop ? './src/core/rpc/desktop.ts' : './src/core/rpc/web.ts', import.meta.url)
        ),
        '@wizardchat/core-wasm': `${corePkg}wizardchat_core.js`,
        // Release notes for every app, at the repo root
        '@whatsnew': fileURLToPath(new URL('../../whatsnew', import.meta.url)),
      },
    },
    server: {
      port: desktop ? 5190 : 5180,
      // Firefox gathers no ICE candidates on pages served from ::1, so calls never connect
      host: desktop ? undefined : '127.0.0.1',
      strictPort: desktop,
      fs: { allow: ['../..'] },
    },
    define: {
      'import.meta.env.APP_VERSION': JSON.stringify(appVersion),
      'import.meta.env.APP_BUILD': JSON.stringify(appBuild),
      'import.meta.env.DESKTOP': JSON.stringify(desktop),
      'import.meta.env.GIF_API_URL': JSON.stringify(
        process.env.GIF_API_URL ?? 'https://gifs.wizardchat.org'
      ),
      'import.meta.env.APP_HOME_URL': JSON.stringify(
        packageJson.homepage ?? 'https://wizardchat.org'
      ),
    },
    optimizeDeps: {
      exclude: ['@wizardchat/core-wasm'],
      rolldownOptions: { plugins: [livekitDataEncryptionPlugin()] },
    },
    worker: { format: 'es' },
    build: { target: 'es2022', outDir: desktop ? 'dist-desktop' : 'dist' },
  };
});
