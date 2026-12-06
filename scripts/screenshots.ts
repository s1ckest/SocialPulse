/**
 * Captures the README screenshots from a running SocialPulse instance that has the synthetic example data loaded.
 *
 *   npm run dev            # in another terminal, then load the example data in the app
 *   node scripts/screenshots.ts [http://127.0.0.1:5180]
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const base = process.argv[2] ?? 'http://127.0.0.1:5180';
const out = join(root, 'docs', 'screenshots');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
try {
  for (const theme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: theme });
    await ctx.addInitScript((t) => localStorage.setItem('socialpulse-theme', t), theme);
    const page = await ctx.newPage();
    const shot = async (hash: string, name: string, prep?: () => Promise<void>) => {
      await page.goto(`${base}/#/${hash}`);
      await page.waitForSelector('.page-title, .welcome', { timeout: 10_000 });
      await page.getByRole('button', { name: '90 days' }).click().catch(() => {});
      await page.waitForTimeout(600);
      await prep?.();
      await page.screenshot({ path: join(out, `${name}-${theme}.png`) });
      console.log(`saved docs/screenshots/${name}-${theme}.png`);
    };
    await shot('overview', 'overview');
    if (theme === 'light') {
      await shot('content', 'content', async () => { await page.locator('.panel').nth(0).scrollIntoViewIfNeeded(); });
      await shot('data', 'import', async () => {
        await page.setInputFiles('input[type=file]', join(root, 'fixtures', 'instagram-meta-business-suite-posts.csv'));
        await page.waitForSelector('.mapping');
      });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
