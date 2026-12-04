// Copies the chosen sounds of the downloaded packs into assets/audio under the
// names the game uses (src/client/sounds.ts). Only listed files are taken.
//
//   node tools/import-audio.mjs <Impact Sounds> <Interface Sounds> <Music Jingles> <Digital Audio> <Music Loop Bundle chiptune>
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [impact, ui, jingles, digital, music] = process.argv.slice(2);
if (!impact || !ui || !jingles || !digital || !music) {
  console.error('usage: node tools/import-audio.mjs <impact sounds> <interface sounds> <music jingles> <digital audio> <chiptune loops>');
  process.exit(1);
}

const out = join(dirname(fileURLToPath(import.meta.url)), '../assets/audio');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'sfx'), { recursive: true });
mkdirSync(join(out, 'music'), { recursive: true });

/** `count` numbered variants of one family: name_000.ogg, name_001.ogg, ... */
const series = (family, count) => Array.from({ length: count }, (_, i) => join(impact, 'Audio', `${family}_00${i}.ogg`));
const iface = (...files) => files.map((f) => join(ui, 'Audio', `${f}.ogg`));
const jingle = (folder, ...files) => files.map((f) => join(jingles, 'Audio', folder, `${f}.ogg`));
const tech = (...files) => files.map((f) => join(digital, 'Audio', `${f}.ogg`));

const sfx = {
  punch: series('impactPunch_heavy', 4),
  bonk: series('impactSoft_medium', 4),
  land: series('impactSoft_heavy', 2),
  glass: series('impactGlass_heavy', 3),
  boom: series('impactPlate_heavy', 2),
  clang: series('impactBell_heavy', 2),
  door: series('impactMetal_heavy', 2),
  deflect: series('impactTin_medium', 3),
  grab: iface('drop_002'),
  'step-carpet': series('footstep_carpet', 4),
  'step-wood': series('footstep_wood', 4),
  'step-concrete': series('footstep_concrete', 4),
  'step-grass': series('footstep_grass', 4),
  uiclick: iface('click_001', 'click_002'),
  join: iface('confirmation_001'),
  box: iface('maximize_003'),
  swap: tech('phaseJump1', 'phaseJump2'),
  gravity: tech('phaserUp3'),
  spawn: tech('powerUp2'),
  goal: jingle('8-Bit jingles', 'jingles_NES00'),
  roundend: jingle('Steel jingles', 'jingles_STEEL01', 'jingles_STEEL02', 'jingles_STEEL14'),
  champion: jingle('Steel jingles', 'jingles_STEEL07'),
};

const tracks = { lobby: 'Puzzle Pieces', round1: 'Box Jump', round2: 'Pixel War 1', ball: 'Go (No Vocal)' };

for (const [name, files] of Object.entries(sfx)) {
  files.forEach((file, i) => copyFileSync(file, join(out, 'sfx', `${name}-${i}.ogg`)));
}
for (const [name, title] of Object.entries(tracks)) {
  copyFileSync(join(music, `Three Red Hearts ${title}.ogg`), join(out, 'music', `${name}.ogg`));
}
console.log(`wrote ${out}: ${Object.values(sfx).flat().length} sounds, ${Object.keys(tracks).length} tracks`);
