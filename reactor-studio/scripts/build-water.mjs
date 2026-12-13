import { mkdir, copyFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distekCues } from '../public/water-distek-cues.js';
import { cytivaCues } from '../public/water-cytiva-cues.js';
import { teaserAssets } from '../server/water-teaser-assets.mjs';

// Keep the runnable bundle independent of browser test tools and local classroom data.
const root = fileURLToPath(new URL('../', import.meta.url));
const destination = join(root, 'dist', 'water');
const files = [
  'server/water-local.mjs', 'server/water-api.mjs', 'server/water-classroom.mjs', 'server/water-engine.mjs',
  'server/water-guide-policy.mjs', 'server/water-byte-range.mjs', 'server/water-teaser-assets.mjs',
  'server/water-guide.mjs', 'server/cli-guide.mjs', 'server/guide-choice.schema.json',
  'public/water-lab.html', 'public/water-lab.css', 'public/water-lab.js',
  'public/water-algae.html', 'public/water-algae.css', 'public/water-algae.js',
  'public/water-algae-model.js', 'public/water-algae-scene.js',
  'public/water-scene.js', 'public/water-readouts.js', 'public/reactor-mark.svg', 'public/favicon.svg',
  'public/water-welcome.mp3', 'public/water-welcome.vtt',
  'public/water-manufacturing.html', 'public/water-manufacturing.css', 'public/water-manufacturing.js',
  'public/water-manufacturing-model.js', 'public/water-manufacturing-cases.js',
  'public/water-manufacturing-intro.js',
  'public/water-intro-check.js', 'public/water-lesson-notebook.js',
  'public/media/intros/distek-questions.mp3', 'public/media/intros/cytiva-questions.mp3',
  ...['mp4','jpg','en.vtt'].map(ext => 'public/media/intros/algae-design-walkthrough.' + ext),
  ...['distek','cytiva'].flatMap(device => ['mp4','jpg','vtt','json'].map(ext => 'public/media/intros/' + device + '-intro.' + ext)),
  'public/water-manufacturing-guide.js', 'public/water-distek-cues.js', 'public/water-cytiva-cues.js',
  'public/water-lessons.css', 'public/water-lessons.js',
  'public/water-lesson-coach.js', 'public/water-lesson-guidance.js', 'public/water-lesson-reasoning.js',
  'public/water-reactor-routes.js',
  'public/water-distek-lessons.js', 'public/water-cytiva-lessons.js',
  ...Object.keys(distekCues).map(key => 'public/water-distek-' + key + '.mp3'),
  ...Object.keys(cytivaCues).map(key => 'public/water-cytiva-' + key + '.mp3')
];
const sources = new Map(files.map(name => [name, join(root, name)]));
for (const [name, source] of teaserAssets) sources.set('public/' + name, source);
if (process.argv.includes('--cloud-assets')) {
  // Keep Wrangler's watched directory in place. Only the browser allowlist
  // belongs in this upload tree, independently of local builds and class data.
  const assets = join(root, 'dist', 'classroom-assets');
  const names = new Set(Array.from(sources.keys()).filter(path => path.startsWith('public/')).map(path => path.slice('public/'.length)));
  await mkdir(assets, {recursive:true});
  async function prune(prefix = '') {
    for (const entry of await readdir(join(assets, prefix), {withFileTypes:true})) {
      const name = prefix + entry.name;
      if (entry.isDirectory() && !entry.isSymbolicLink()) await prune(name + '/');
      else if (entry.isSymbolicLink() || !names.has(name)) await unlink(join(assets, name));
    }
  }
  await prune();
  for (const name of names) {
    const target = join(assets, name);
    await mkdir(dirname(target), {recursive:true});
    await copyFile(sources.get('public/' + name), target);
  }
  console.log('Built the public classroom assets.');
  process.exit(0);
}
for (const [name, source] of sources) {
  const target = join(destination, name);
  await mkdir(dirname(target), { recursive:true });
  await copyFile(source, target);
}
await writeFile(join(destination, 'package.json'), JSON.stringify({
  name: 'reactor-studio-water-lab', private:true, type:'module',
  scripts:{start:'node --experimental-sqlite start.mjs'}
}, null, 2) + '\n');
await writeFile(join(destination, 'start.mjs'), [
  "import { homedir } from 'node:os';",
  "import { join } from 'node:path';",
  "import { startWaterServer } from './server/water-local.mjs';",
  "const filename = process.env.WATER_LAB_DB || join(homedir(), '.reactor-studio', 'water-lab.sqlite');",
  "startWaterServer({filename, port:Number(process.env.WATER_LAB_PORT || 4176)});",
  ''
].join('\n'));
console.log('Local lab bundled in dist/water. Start it there with npm start.');
