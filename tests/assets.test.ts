import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { SAMPLES, TRACKS } from '../src/client/sounds.ts';
import { MAPS } from '../src/shared/maps/index.ts';

// The tests run from dist/tests.
const asset = (path: string) => new URL(`../../assets/${path}`, import.meta.url);

test('every sound and track the game asks for ships, and nothing else', () => {
  const wanted = Object.entries(SAMPLES).flatMap(([name, s]) => Array.from({ length: s.n }, (_, i) => `${name}-${i}.ogg`));
  assert.deepEqual(readdirSync(asset('audio/sfx')).sort(), wanted.sort());
  assert.deepEqual(readdirSync(asset('audio/music')).sort(), TRACKS.map((t) => `${t}.ogg`).sort());
});

test('every model the arenas place is in the model file', () => {
  const file = readFileSync(asset('models.bin'));
  const { models } = JSON.parse(file.toString('utf8', 4, 4 + file.readUInt32LE(0))) as { models: Record<string, unknown> };
  for (const map of Object.values(MAPS)) {
    for (const d of map.decorations) if (d.kind === 'model') assert.ok(models[d.model!], `${map.id}: ${d.model}`);
  }
  assert.ok(existsSync(new URL('../../CREDITS.md', import.meta.url)), 'attribution is missing');
});
