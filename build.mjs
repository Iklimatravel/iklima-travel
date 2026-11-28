import { mkdir, copyFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, 'dist');
const assets = ['index.html', 'privacy.html', 'robots.txt', 'sitemap.xml', 'tours.json'];
JSON.parse(await readFile(path.join(root, 'tours.json'), 'utf8'));
await mkdir(output, { recursive: true });
for (const file of assets) await copyFile(path.join(root, file), path.join(output, file));
console.log(`Built ${assets.length} static files in dist/; original HTML and photos preserved.`);
