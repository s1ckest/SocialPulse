import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { closeBrowser } from './report.ts';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT ?? 5180);
// Loopback only: the app has no login, so it must not be reachable from the network by default.
const host = process.env.HOST ?? '127.0.0.1';
const dbFile = resolve(process.env.SOCIALPULSE_DB ?? join(root, 'data', 'socialpulse.db'));
const db = openDb(dbFile);

const app = createApp({ db, samplesDir: join(root, 'src', 'web', 'public', 'samples') });

if (dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({ configFile: join(root, 'vite.config.ts'), server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
} else {
  const web = join(root, 'dist', 'web');
  if (!existsSync(join(web, 'index.html'))) {
    console.error('The web app is not built yet. Run "npm run build" first, or use "npm run dev".');
    process.exit(1);
  }
  app.use(express.static(web, { index: 'index.html', maxAge: '1h' }));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(join(web, 'index.html')) : next()));
}

const server = app.listen(port, host, () => {
  console.log(`SocialPulse running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${dev ? ' (development)' : ''}`);
  console.log(`Data is stored in ${dbFile}`);
}).on('error', (e) => {
  console.error(`Could not start the server: ${e.message}`);
  process.exit(1);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { server.close(); void closeBrowser().finally(() => { db.close(); process.exit(0); }); });
}
