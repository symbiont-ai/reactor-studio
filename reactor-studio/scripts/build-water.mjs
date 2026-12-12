import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distekCues } from '../public/water-distek-cues.js';
import { cytivaCues } from '../public/water-cytiva-cues.js';

// Keep the runnable bundle independent of browser test tools and local classroom data.
const root = fileURLToPath(new URL('../', import.meta.url));
const destination = join(root, 'dist', 'water');
const files = [
  'server/water-local.mjs', 'server/water-api.mjs', 'server/water-engine.mjs',
  'server/water-guide.mjs', 'server/cli-guide.mjs', 'server/guide-choice.schema.json',
  'public/water-lab.html', 'public/water-lab.css', 'public/water-lab.js',
  'public/water-scene.js', 'public/water-readouts.js', 'public/reactor-mark.svg', 'public/favicon.svg',
  'public/water-welcome.mp3', 'public/water-welcome.vtt',
  'public/water-manufacturing.html', 'public/water-manufacturing.css', 'public/water-manufacturing.js',
  'public/water-manufacturing-model.js', 'public/water-manufacturing-cases.js',
  'public/water-manufacturing-intro.js',
  'public/water-intro-check.js', 'public/water-lesson-notebook.js',
  'public/media/intros/distek-questions.mp3', 'public/media/intros/cytiva-questions.mp3',
  ...['distek','cytiva'].flatMap(device => ['mp4','jpg','vtt','json'].map(ext => 'public/media/intros/' + device + '-intro.' + ext)),
  'public/water-manufacturing-guide.js', 'public/water-distek-cues.js', 'public/water-cytiva-cues.js',
  'public/water-lessons.css', 'public/water-lessons.js',
  'public/water-lesson-coach.js', 'public/water-lesson-guidance.js', 'public/water-lesson-reasoning.js',
  'public/water-reactor-routes.js',
  'public/water-distek-lessons.js', 'public/water-cytiva-lessons.js',
  ...Object.keys(distekCues).map(key => 'public/water-distek-' + key + '.mp3'),
  ...Object.keys(cytivaCues).map(key => 'public/water-cytiva-' + key + '.mp3')
];
for (const name of files) {
  const target = join(destination, name);
  await mkdir(dirname(target), { recursive:true });
  await copyFile(join(root, name), target);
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
