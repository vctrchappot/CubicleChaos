// Converts selected models of the source asset packs into assets/models.bin:
// flat-shaded, vertex-coloured triangles, already scaled and oriented for the game.
// The game itself only needs that file; run this again after changing the list.
//
//   node tools/import-assets.mjs <Office Pack> <Kenney Blaster Kit> <Kenney Furniture Kit> <Kenney Mini Characters> <Kenney City Kit Commercial> <Kenney City Kit Suburban> <Construction Pack> <Kenney Space Station Kit>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

/*
 * name: key used by the client. file: path inside the pack.
 * yaw: degrees around Y, applied before scaling. In game, "front" is -Z.
 * size: target size in metres [x, y, z]; null keeps the proportions for that axis.
 * anchor 'origin' keeps the model's own origin (gun grips), otherwise it is centred.
 * recolor: material name -> colour, to match the game's palette; color: one colour for all.
 */
const OFFICE = [
  // Physics props: sizes match PROP_SHAPES in src/shared/content.ts.
  { name: 'chair', file: 'Office Chair/OfficeChair.fbx', size: [0.62, 1.0, 0.66], yaw: 180, recolor: { Chair: '#3f5c9a', Grey: '#9aa0ab', Black: '#2b2f38' } },
  { name: 'monitor', file: 'Computer Screen/computerScreen.obj', size: [0.76, 0.54, 0.2], yaw: 0, recolor: { metal: '#4cc3ff', metalDark: '#2b2f38' } },
  { name: 'printer', file: 'Office Printer / Copier/model.obj', size: [0.9, 0.6, 0.7], yaw: 0, space: 'srgb' },
  { name: 'box', file: 'Cardboard Box/Cardboard Box.fbx', size: [0.56, 0.5, 0.56], yaw: 0, recolor: { mat19: '#8a6238', mat20: '#c89a63' } },
  { name: 'plant', file: 'Houseplant/Houseplant_2.fbx', size: [0.64, 0.9, 0.64], yaw: 0 },
  { name: 'cooler', file: 'Water Cooler/WaterCooler.obj', size: [0.54, 1.3, 0.56], yaw: 90 },
  { name: 'bin', file: 'Trashcan/Trashcan_Cylindric.fbx', size: [0.43, 0.56, 0.43], yaw: 0, recolor: { LightMetal: '#8a909c' } },
  // Pickup.
  { name: 'mug', file: 'Mug/496 Mugs.obj', size: [null, 0.34, null], yaw: 0 },
  // Furniture standing in for collision boxes of the map (stretched to the box).
  { name: 'desk', file: 'Desk/Desk.fbx', size: [1.8, 0.8, 0.9], yaw: 0, recolor: { Wood: '#e8d2ac', DarkWood: '#a98a64' } },
  { name: 'couch', file: 'Couch Medium/Couch_Medium1.fbx', size: [3, 1.15, 0.9], yaw: 0, recolor: { Couch_Blue: '#e0795a', Black: '#3a2b2b' } },
  { name: 'table', file: 'Table/model.obj', size: [2, 0.8, 1.2], yaw: 0, color: '#b9845a' },
  { name: 'coffeetable', file: 'Coffee Table/model.obj', size: [1.4, 0.42, 0.8], yaw: 0, space: 'srgb' },
  { name: 'vending', file: 'Vending Machine/vendo.fbx', size: [1.2, 2.2, 1.4], yaw: 180 },
  { name: 'cabinet', file: 'File Cabinet/FileCabinet.fbx', size: [0.7, 1.4, 0.65], yaw: 90, recolor: { Metal_1: '#8d97a8', Metal_Handle: '#d9dee6' } },
  { name: 'bookshelf', file: 'Medium Book Shelf/MediumBookShelf1.fbx', size: [2.6, 2.2, 0.45], yaw: 180 },
  // Small decoration without collision.
  { name: 'keyboard', file: 'Keyboard/1329_Keyboard.obj', size: [0.5, null, null], yaw: 0 },
  { name: 'phone', file: 'Office Phone/Phone.fbx', size: [0.26, null, null], yaw: 180, recolor: { 'Grey Plastic': '#3a3f4b' } },
  { name: 'soda', file: 'Soda/Soda.fbx', size: [null, 0.17, null], yaw: 0 },
  { name: 'clock', file: 'Analog clock/1345 Analog Clock.obj', size: [null, 0.7, null], yaw: 90 },
  { name: 'whiteboard', file: 'Whiteboard/WhiteBoard_01.obj', size: [3.4, 1.7, null], yaw: 180 },
  { name: 'exitsign', file: 'Fire Exit Sign/FireExitSign.fbx', size: [null, 0.42, null], yaw: 0 },
  // Gadget.
  { name: 'extinguisher', file: 'Fire Extinguisher/Extinguisher.obj', size: [null, 0.4, null], yaw: 0 },
];

/* Kenney "Furniture Kit" (CC0), used for the school. Its colours are already sRGB. */
const school = (name, file, size, extra = {}) => ({ name, file: `Models/${file}.obj`, size, yaw: 0, space: 'srgb', ...extra });
const KENNEY = [
  school('bench', 'bench', [2, 0.5, 0.5]),
  school('locker', 'bookcaseClosedDoors', [0.9, 1.9, 0.5], { recolor: { wood: '#4a7fb5', metal: '#d9dee6' } }),
  school('pupildesk', 'table', [1.3, 0.75, 0.8]),
  school('longtable', 'tableCross', [3.6, 0.78, 1.2]),
  school('teacherdesk', 'desk', [2.2, 0.8, 1]),
  school('counterbar', 'kitchenBar', [5, 1, 0.8], { recolor: { wood: '#e0795a' } }),
  school('fridge', 'kitchenFridge', [0.9, 1.9, 0.8]),
  school('bigshelf', 'bookcaseClosedWide', [2.4, 2, 0.5]),
  school('staffsofa', 'loungeSofa', [2.6, 1, 1]),
  school('coatrack', 'coatRackStanding', [null, 1.7, null]),
  school('laptop', 'laptop', [0.45, null, null]),
  school('books', 'books', [0.35, null, null]),
  school('speaker', 'speaker', [null, 0.9, null]),
  school('plantsmall', 'plantSmall2', [null, 0.4, null]),
  school('kitchendoor', 'kitchenCabinet', [0.8, 1, 0.7]),
];

/* Decoration without collision from both sources. Only one dimension is given; the rest follows. */
const deco = (name, file, size, extra = {}) => ({ name, file, size, yaw: 0, ...extra });
const wide = (w) => [w, null, null];
const high = (h) => [null, h, null];
const OFFICE_DECO = [
  deco('airvent', 'Air Vent/AirVent.obj', wide(0.7), { yaw: 90 }),
  deco('officefan', 'Ceiling Fan/Ceiling Fan.fbx', wide(1.6)),
  deco('trophy', 'Trophy/Trophy_01.obj', high(0.4)),
  deco('cctv', 'CCTV Camera/cam6.obj', high(0.32)),
  deco('binder', 'Binder/Binder.obj', high(0.32)),
  deco('bookstack', 'Book Stack/model.obj', high(0.22), { space: 'srgb' }),
  deco('stapler', 'Stapler/Stapler.obj', [null, null, 0.2]),
  deco('papers', 'Various Stacks of Paper/model.obj', wide(0.5), { space: 'srgb' }),
  deco('paperstack', 'Small Stack of Paper/model.obj', wide(0.3), { space: 'srgb' }),
  deco('pens', 'Pens/Pens.obj', wide(0.28)),
  deco('briefcase', 'Briefcase/Briefcase.obj', high(0.34)),
];
const kit = (name, file, size, extra = {}) => school(name, file, size, extra);

/* Kenney "City Kit" (CC0): the skyline outside. Normalised to a height of one. */
const city = (name, file) => ({ name, file: `Models/OBJ format/${file}.obj`, size: [null, 1, null], yaw: 0 });
const CITY = [
  ...['a', 'b', 'c', 'd', 'e'].map((k) => city(`city-tower-${k}`, `building-skyscraper-${k}`)),
  ...['a', 'b', 'c', 'd', 'e', 'f'].map((k) => city(`city-block-${k}`, `low-detail-building-${k}`)),
  city('city-block-g', 'low-detail-building-wide-a'),
  city('city-block-h', 'low-detail-building-wide-b'),
];
const TREES = [city('tree-large', 'tree-large'), city('tree-small', 'tree-small')];

/*
 * Kenney "Blaster Kit" (CC0): chunky toy blasters as bodies of slapstick gadgets,
 * with their own attachments in render/models.ts. `at` puts the origin near the
 * grip: that share of the height and of the length lies below and in front of it.
 */
const blaster = (name, letter, length) => ({ name, file: `Models/OBJ format/blaster-${letter}.obj`, length, yaw: 0, space: 'srgb', at: [0.45, 0.78] });
const GUNS = [
  blaster('gun-boxer', 'h', 0.44),
  blaster('gun-taser', 'k', 0.34),
  blaster('gun-blower', 'r', 0.5),
  blaster('gun-plunger', 'd', 0.5),
  blaster('gun-gravity', 'l', 0.44),
  blaster('gun-confetti', 'b', 0.44),
  blaster('gun-cake', 'g', 0.48),
  blaster('gun-chicken', 'q', 0.46),
];

/* "Low Poly Construction Pack" by Anker's Assets (CC0), FBX only: the site. */
const site = (name, file, size, extra = {}) => ({ name, file: `Low Poly Construction/${file}.fbx`, size, yaw: 0, ...extra });
const CONSTRUCTION = [
  site('cone', 'Cone A', high(0.7)),
  site('barrier', 'Barrier A', high(0.95)),
  site('barrel', 'Barrel A', high(0.95)),
  site('mixer', 'Cement Mixer', high(1.3)),
  site('wheelbarrow', 'Wheelbarrow', high(0.7)),
  site('pallet', 'Pallet', high(0.16)),
  site('cementbags', 'Cement Bag B', high(0.3)),
  site('toiletcabin', 'Toilet A', high(2.3)),
  site('toolbox', 'Toolbox', high(0.3)),
  site('helmet', 'Helmet', high(0.2)),
  site('spool', 'Spool A', high(0.9)),
  site('worklight', 'Work Light A', high(1.5)),
  site('skip', 'Skip', high(1.2)),
];

/* Kenney "Space Station Kit" (CC0): consoles and cargo for the orbit branch. */
const orbit = (name, file, size) => ({ name, file: `Models/OBJ format/${file}.obj`, size, yaw: 180, space: 'srgb' });
const STATION = [
  orbit('console', 'computer-wide', [1.4, null, null]),
  orbit('terminal', 'computer', [null, 1.1, null]),
  orbit('serverbank', 'computer-system', [null, 1.5, null]),
  orbit('walldisplay', 'display-wall-wide', [2, null, null]),
  orbit('cargo', 'container', [null, 0.9, null]),
  orbit('cargotall', 'container-tall', [null, 1.3, null]),
  orbit('holotable', 'table-display-planet', [1.4, null, null]),
];

/*
 * Kenney "Mini Characters" (CC0). The keys match FIGURES in src/shared/content.ts.
 * Every character becomes six rigid parts that the game hangs onto its own joints.
 */
const FIGURES = {
  chefin: 'female-d', chef: 'male-d', it: 'male-e', praktikantin: 'female-b',
  lehrerin: 'female-c', hauswart: 'worker', aufsicht: 'male-c', roboter: 'robot',
};
const PARTS = { torso: 'torso', head: 'head', 'arm-left': 'armL', 'arm-right': 'armR', 'leg-left': 'legL', 'leg-right': 'legR' };
/** Vertices in this colour are repainted with the player's colour at runtime. */
const TINT = [255, 0, 254];

// The loaders expect a browser; texture images are read separately below.
globalThis.window ??= globalThis;
globalThis.self ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) };

/** Minimal PNG reader for the tiny palette textures (8 bit, not interlaced). */
function readPng(path) {
  const data = readFileSync(path);
  let width = 0, height = 0, type = 0, depth = 0, palette = null;
  const idat = [];
  for (let at = 8; at < data.length; ) {
    const length = data.readUInt32BE(at);
    const chunk = data.toString('latin1', at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + length);
    if (chunk === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      type = body[9];
      if (body[12] !== 0) throw new Error(`interlaced PNG: ${path}`);
    } else if (chunk === 'PLTE') palette = body;
    else if (chunk === 'IDAT') idat.push(body);
    at += 12 + length;
  }
  if (width > 4096 || height > 4096 || depth !== 8) throw new Error(`unsupported PNG: ${path}`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predictor) & 255;
    }
  }
  return (u, v) => {
    const x = Math.min(width - 1, Math.floor((((u % 1) + 1) % 1) * width));
    const y = Math.min(height - 1, Math.floor((((1 - v) % 1) + 1) % 1 * height));
    const at = y * stride + x * channels;
    if (type === 3) return [...palette.subarray(pixels[at] * 3, pixels[at] * 3 + 3)];
    return channels < 3 ? [pixels[at], pixels[at], pixels[at]] : [pixels[at], pixels[at + 1], pixels[at + 2]];
  };
}

function readMtl(path) {
  const materials = new Map();
  let current;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const [key, ...rest] = line.trim().split(/\s+/);
    if (key === 'newmtl') materials.set(rest.join(' '), (current = { rgb: [0.8, 0.8, 0.8], sample: null }));
    else if (key === 'Kd' && current) current.rgb = rest.slice(0, 3).map(Number);
    else if (key === 'map_Kd' && current) {
      const file = rest.join(' ').split(/[\\/]/).pop();
      // Only the file name counts, so a pack cannot point anywhere else.
      const texture = [join(dirname(path), file), join(dirname(path), 'Textures', file)].find((candidate) => existsSync(candidate));
      if (file.toLowerCase().endsWith('.png') && texture) current.sample = readPng(texture);
    }
  }
  return materials;
}

const linearToSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
const hexBytes = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/* Needs the Kenney helper above, so it is listed here. */
const KENNEY_DECO = [
  kit('microwave', 'kitchenMicrowave', [0.55, null, null]),
  kit('espresso', 'kitchenCoffeeMachine', [null, 0.4, null]),
  kit('blender', 'kitchenBlender', [null, 0.4, null]),
  kit('mouse', 'computerMouse', [0.09, null, null]),
  kit('pottedplant', 'pottedPlant', [null, 0.85, null]),
  kit('succulent', 'plantSmall1', [null, 0.3, null]),
  kit('fern', 'plantSmall3', [null, 0.34, null]),
  kit('floorlamp', 'lampRoundFloor', [null, 1.7, null]),
  kit('tablelamp', 'lampRoundTable', [null, 0.45, null]),
  kit('sidetable', 'sideTable', [0.8, null, null]),
  kit('television', 'televisionModern', [1.8, null, null]),
  kit('radio', 'radio', [0.45, null, null]),
  kit('openbox', 'cardboardBoxOpen', [0.55, null, null]),
  kit('rug-round', 'rugRound', [3, null, null]),
  kit('rug-soft', 'rugRounded', [3, null, null]),
];

/** Returns flat arrays of positions and sRGB colour bytes, three vertices per triangle. */
function load(dir, entry) {
  const path = join(dir, entry.file);
  const positions = [];
  const colors = [];
  let root;
  let mtl = new Map();
  const fbx = path.endsWith('.fbx');
  if (fbx) {
    const buffer = readFileSync(path);
    root = new FBXLoader().parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), '');
  } else {
    const text = readFileSync(path, 'utf8');
    root = new OBJLoader().parse(text);
    const lib = /^mtllib (.+)$/m.exec(text)?.[1].trim();
    if (lib && existsSync(join(dirname(path), lib))) mtl = readMtl(join(dirname(path), lib));
  }
  root.updateMatrixWorld(true);
  const turn = new THREE.Matrix4().makeRotationY(((entry.yaw ?? 0) * Math.PI) / 180);
  const point = new THREE.Vector3();
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const list = [mesh.material].flat();
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    const matrix = turn.clone().multiply(mesh.matrixWorld);
    const flipped = matrix.determinant() < 0;
    for (const group of groups) {
      const material = list[group.materialIndex] ?? list[0];
      const info = mtl.get(material.name);
      for (let i = group.start; i + 2 < Math.min(group.start + group.count, count); i += 3) {
        const corners = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
        if (flipped) corners.reverse();
        let rgb;
        if (entry.color) {
          rgb = hexBytes(entry.color);
        } else if (entry.recolor?.[material.name]) {
          rgb = hexBytes(entry.recolor[material.name]);
        } else if (info?.sample && uv) {
          const u = corners.reduce((sum, c) => sum + uv.getX(c), 0) / 3;
          const v = corners.reduce((sum, c) => sum + uv.getY(c), 0) / 3;
          rgb = info.sample(u, v);
        } else {
          // Blender exports linear colours, which the loaders mistake for sRGB.
          const source = info ? info.rgb : material.color.getRGB({}, THREE.SRGBColorSpace);
          const values = Array.isArray(source) ? source : [source.r, source.g, source.b];
          rgb = values.map((value) => byte(entry.space === 'srgb' ? value : linearToSrgb(value)));
        }
        for (const corner of corners) {
          point.fromBufferAttribute(position, corner).applyMatrix4(matrix);
          positions.push(point.x, point.y, point.z);
          colors.push(...rgb);
        }
      }
    }
  });
  return { positions, colors };
}

/** Reads a binary glTF without textures or scene graph, just what the parts need. */
function readGlb(path) {
  const data = readFileSync(path);
  const jsonLength = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + jsonLength));
  const bin = data.subarray(28 + jsonLength);
  const TYPES = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] };
  const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const accessor = (index) => {
    const a = json.accessors[index];
    const view = json.bufferViews[a.bufferView];
    const [size, read] = TYPES[a.componentType];
    const width = WIDTHS[a.type];
    const stride = view.byteStride ?? size * width;
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: width }, (_, k) => bin[read](start + i * stride + k * size)));
  };
  return { json, accessor };
}

/**
 * Splits a character into its parts. Each part is given relative to its pivot,
 * turned to face -Z; arms are rotated to hang down like the legs.
 */
function loadFigure(dir, file) {
  const { json, accessor } = readGlb(join(dir, `character-${file}.glb`));
  const palette = readPng(join(dir, 'Textures/colormap.png'));
  const world = new Map();
  const walk = (index, parent) => {
    const node = json.nodes[index];
    const at = (node.translation ?? [0, 0, 0]).map((v, a) => v + parent[a]);
    world.set(index, at);
    for (const child of node.children ?? []) walk(child, at);
  };
  for (const root of json.scenes[json.scene ?? 0].nodes) walk(root, [0, 0, 0]);

  const parts = Object.fromEntries(Object.values(PARTS).map((p) => [p, { positions: [], colors: [] }]));
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    const skin = json.skins[node.skin];
    for (const primitive of json.meshes[node.mesh].primitives) {
      const position = accessor(primitive.attributes.POSITION);
      const uv = accessor(primitive.attributes.TEXCOORD_0);
      const joints = accessor(primitive.attributes.JOINTS_0);
      const weights = accessor(primitive.attributes.WEIGHTS_0);
      const indices = accessor(primitive.indices).map((v) => v[0]);
      const jointOf = (v) => skin.joints[joints[v][weights[v].indexOf(Math.max(...weights[v]))]];
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const corners = indices.slice(i, i + 3);
        const joint = jointOf(corners[0]);
        const part = PARTS[json.nodes[joint].name] ?? 'torso';
        const pivot = world.get(joint);
        // glTF counts v from the top, the sampler from the bottom.
        const u = corners.reduce((sum, c) => sum + uv[c][0], 0) / 3;
        const v = corners.reduce((sum, c) => sum + uv[c][1], 0) / 3;
        const rgb = palette(u, 1 - v);
        for (const corner of corners) {
          let [x, y, z] = position[corner].map((value, a) => value - pivot[a]);
          // Half a turn: the models face +Z.
          x = -x;
          z = -z;
          if (part === 'armL') [x, y] = [-y, x];
          else if (part === 'armR') [x, y] = [y, -x];
          parts[part].positions.push(x, y, z);
          parts[part].colors.push(...rgb);
        }
      }
    }
  }

  // The most common colour on the torso is the shirt, in all its shades.
  const area = new Map();
  const { positions, colors } = parts.torso;
  for (let i = 0; i < positions.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((o) => new THREE.Vector3(...positions.slice(i + o, i + o + 3)));
    const key = colors.slice(i, i + 3).join();
    area.set(key, (area.get(key) ?? 0) + b.sub(a).cross(c.sub(a)).length());
  }
  const shirt = [...area].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
  for (const name of ['torso', 'armL', 'armR']) {
    const list = parts[name].colors;
    for (let i = 0; i < list.length; i += 3) {
      if (Math.hypot(list[i] - shirt[0], list[i + 1] - shirt[1], list[i + 2] - shirt[2]) < 40) list.splice(i, 3, ...TINT);
    }
  }
  return parts;
}

/** Scales into metres and quantises to 16 bit within the bounding box. */
function encode(entry, { positions, colors }) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  const extent = max.map((v, a) => v - min[a] || 1);
  const wanted = entry.length ? [null, null, entry.length] : entry.size;
  const given = wanted.map((v, a) => (v === null ? null : v / extent[a])).filter((v) => v !== null);
  const uniform = given.reduce((sum, v) => sum + v, 0) / given.length;
  // Raw entries keep the source units; the game scales them itself.
  const scale = entry.raw ? [1, 1, 1] : wanted.map((v, a) => (v === null ? uniform : v / extent[a]));
  if (entry.thick) scale[0] *= entry.thick;
  const size = extent.map((v, a) => v * scale[a]);
  const start = entry.anchor === 'origin' ? min.map((v, a) => v * scale[a]) : size.map((v) => -v / 2);
  if (entry.at) [start[1], start[2]] = [-entry.at[0] * size[1], -entry.at[1] * size[2]];
  const quantised = new Uint16Array(positions.length);
  for (let i = 0; i < positions.length; i++) quantised[i] = Math.round(((positions[i] - min[i % 3]) / extent[i % 3]) * 65535);
  const round = (v) => Math.round(v * 10000) / 10000;
  return {
    meta: { count: positions.length / 3, min: start.map(round), size: size.map(round) },
    positions: Buffer.from(quantised.buffer),
    // Padded so that the next model starts on an even byte.
    colors: Buffer.from(colors.length % 2 ? [...colors, 0] : colors),
  };
}

const [officeDir, blasterDir, kenneyDir, figureDir, cityDir, suburbDir, constructionDir, stationDir] = process.argv.slice(2);
if (!stationDir) {
  console.error('usage: node tools/import-assets.mjs <office pack> <blaster kit> <furniture kit> <mini characters> <city kit commercial> <city kit suburban> <construction pack> <space station kit>');
  process.exit(1);
}

const models = {};
const chunks = [];
let offset = 0;
function add(entry, triangles) {
  const { meta, positions, colors } = encode(entry, triangles);
  models[entry.name] = { offset, ...meta };
  chunks.push(positions, colors);
  offset += positions.length + colors.length;
  console.log(`${entry.name.padEnd(24)} ${String(meta.count / 3).padStart(6)} triangles  ${meta.size.join(' × ')}`);
}
for (const [dir, list] of [
  [officeDir, OFFICE], [officeDir, OFFICE_DECO], [blasterDir, GUNS], [kenneyDir, KENNEY], [kenneyDir, KENNEY_DECO], [cityDir, CITY], [suburbDir, TREES], [constructionDir, CONSTRUCTION], [stationDir, STATION],
]) {
  for (const entry of list) add(entry, load(dir, entry));
}
for (const [figure, file] of Object.entries(FIGURES)) {
  for (const [part, triangles] of Object.entries(loadFigure(figureDir, file))) {
    add({ name: `fig-${figure}-${part}`, anchor: 'origin', raw: true, size: [null, null, null] }, triangles);
  }
}
let header = JSON.stringify({ models });
// 4 byte length + header must be even for the 16 bit views.
if (Buffer.byteLength(header) % 2) header += ' ';
const length = Buffer.alloc(4);
length.writeUInt32LE(Buffer.byteLength(header));
const out = join(dirname(fileURLToPath(import.meta.url)), '../assets/models.bin');
const file = Buffer.concat([length, Buffer.from(header), ...chunks]);
writeFileSync(out, file);
console.log(`wrote ${out} (${(file.length / 1024).toFixed(0)} KiB)`);
