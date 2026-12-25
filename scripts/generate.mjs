import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchStats } from './github.mjs';
import { renderSvg, renderHero, renderIndex } from './render.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function fetchViews(username, fetchImpl = fetch) {
  try {
    const url = `https://komarev.com/ghpvc/?username=${encodeURIComponent(username)}&label=views&style=flat-square`;
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const svg = await response.text();
    const match = svg.match(/aria-label="views:\s*([\d,]+)"/i) || svg.match(/>([\d,]+)<\/text>\s*<\/g>\s*<\/svg>/i);
    if (!match) return null;
    const parsed = Number(match[1].replaceAll(',', ''));
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--demo')) throw new Error('Usage: node scripts/generate.mjs [--demo]');
  const demo = args.includes('--demo');
  if (demo && process.env.GITHUB_ACTIONS === 'true') throw new Error('Sample data must not be published by GitHub Actions.');
  const config = JSON.parse(await readFile(resolve(root, 'config.json'), 'utf8'));
  const username = process.env.PROFILE_USERNAME || config.username;
  if (typeof username !== 'string' || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username)) throw new Error('Invalid GitHub username.');
  const out = resolve(root, 'dist');
  const stats = demo
    ? JSON.parse(await readFile(resolve(root, 'test/fixture.json'), 'utf8'))
    : await fetchStats(username, process.env.GH_TOKEN || process.env.GITHUB_TOKEN);
  const views = demo ? 1002 : await fetchViews(username);
  // Finish fetching and rendering before any publishable files are written.
  const files = {
    'metrics-dark.svg': renderSvg(stats, 'dark', demo),
    'metrics-light.svg': renderSvg(stats, 'light', demo),
    'stats.json': JSON.stringify({ ...stats, views, sample: demo }, null, 2) + '\n',
    'index.html': renderIndex(stats, demo)
  };
  for (const theme of ['dark', 'light']) {
    const profile = await readFile(resolve(root, `assets/profile-${theme}.svg`), 'utf8');
    files[`hero-${theme}.svg`] = renderHero(profile, files[`metrics-${theme}.svg`], { views, theme });
    files[`hero-mobile-${theme}.svg`] = await readFile(resolve(root, `assets/hero-mobile-${theme}.svg`), 'utf8');
  }
  await mkdir(out, { recursive: true });
  await Promise.all(Object.entries(files).map(([name, content]) => writeFile(resolve(out, name), content)));
  console.log(`Generated ${demo ? 'SAMPLE' : 'live'} stats for ${stats.username} in dist/`);
}

main().catch(error => {
  console.error(`Generation failed: ${error.message}`);
  process.exitCode = 1;
});
