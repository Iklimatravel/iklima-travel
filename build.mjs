import { mkdir, copyFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, 'dist');
const data = JSON.parse(await readFile(path.join(root, 'site-assets.json'), 'utf8'));
const template = await readFile(path.join(root, 'source/template.html'), 'utf8');
const html = template.replaceAll('__MARK__', data.mark).replaceAll('__PH__', JSON.stringify(data.photos))
  .replaceAll('__FB__', JSON.stringify(data.fallbacks)).replaceAll('__HERO__', data.photos.hero).replaceAll('__HEROFB__', data.fallbacks.hero);
if (/__[A-Z]+__/.test(html)) throw new Error('Unresolved template placeholder');
const {writeFile} = await import('node:fs/promises');
await writeFile(path.join(root,'index.html'),html,'utf8');
const assets = ['index.html', 'privacy.html', 'robots.txt', 'sitemap.xml', 'tours.json', 'analytics.js'];
JSON.parse(await readFile(path.join(root, 'tours.json'), 'utf8'));
await mkdir(output, { recursive: true });
for (const file of assets) await copyFile(path.join(root, file), path.join(output, file));
console.log(`Built ${assets.length} static files in dist/; existing design and image assets retained.`);
