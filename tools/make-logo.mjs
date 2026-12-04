// Draws the logo: assets/logo.svg (full emblem), assets/logo-wide.svg (one line, for headers)
// and assets/icon.svg (browser tab). The game font is embedded, so each file stands on its own.
// favicon.ico and apple-touch-icon.png are snapshots of icon.svg: renew them after changing it.
//   node tools/make-logo.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const at = (path) => fileURLToPath(new URL(path, root));
const font = readFileSync(at('node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2')).toString('base64');

const INK = '#221a3a';
const WHITE = '#ffffff';
const CREAM = '#fff7e3';
const YELLOW = '#ffd23f';
const ORANGE = '#ff8a3d';
const PINK = '#ff5fa2';
const RED = '#ff4d5e';
const PURPLE = '#7c4dff';
const BLUE = '#35c4ff';

const n = (v) => Math.round(v * 10) / 10;
const line = (width = 9) => `stroke="${INK}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"`;
const group = (x, y, turn, scale, body) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">${body}</g>`;

/** Comic explosion: `points` spikes around an ellipse, a little irregular. */
function burst(cx, cy, rx, ry, points, depth, turn = 0) {
  const uneven = [1, 0.9, 1.06, 0.94, 1.02, 0.88];
  const corners = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = turn + (i / (points * 2)) * Math.PI * 2;
    const r = i % 2 ? depth : uneven[(i / 2) % uneven.length];
    corners.push(`${n(cx + Math.cos(angle) * rx * r)},${n(cy + Math.sin(angle) * ry * r)}`);
  }
  return corners.join(' ');
}

const star = (x, y, size, fill) => `<polygon points="${burst(x, y, size, size, 4, 0.34, -Math.PI / 2)}" fill="${fill}" ${line(5)}/>`;

/** One wall of a cubicle, with a metal frame, feet and something pinned to it. */
const partition = (note) => `
  <rect x="-92" y="-112" width="184" height="224" rx="14" fill="#c9d3e6" ${line()}/>
  <rect x="-72" y="-92" width="144" height="184" rx="6" fill="${BLUE}" ${line(7)}/>
  <path d="M-56 -60 H56 M-56 -20 H56 M-56 20 H56 M-56 60 H56" stroke="#1d9fd8" stroke-width="6" stroke-linecap="round" opacity="0.5"/>
  <rect x="-70" y="110" width="26" height="30" rx="6" fill="${INK}"/>
  <rect x="44" y="110" width="26" height="30" rx="6" fill="${INK}"/>
  ${note}`;

const sticky = (x, y, turn, fill) => group(x, y, turn, 1, `
  <rect x="-30" y="-30" width="60" height="60" fill="${fill}" ${line(5)}/>
  <path d="M-17 -6 H17 M-17 9 H8" ${line(5)}/>
  <circle cx="0" cy="-25" r="8" fill="${RED}" ${line(4)}/>`);

const paper = (x, y, turn, scale = 1) => group(x, y, turn, scale, `
  <path d="M-32 -42 H16 L32 -26 V42 H-32 Z" fill="${WHITE}" ${line(6)}/>
  <path d="M16 -42 V-26 H32" fill="none" ${line(5)}/>
  <path d="M-18 -16 H14 M-18 0 H18 M-18 16 H6" stroke="${PURPLE}" stroke-width="5" stroke-linecap="round"/>`);

/** Coffee mug, tipping over, the coffee on its way out. */
const mug = `
  <path d="M-18 -62 C-34 -104 -78 -92 -84 -128 C-52 -112 -40 -134 -20 -112 C-18 -140 14 -136 8 -108 C30 -128 58 -112 38 -88 C30 -74 22 -70 20 -60 Z" fill="#8a5533" ${line(7)}/>
  <circle cx="-96" cy="-86" r="11" fill="#8a5533" ${line(6)}/>
  <circle cx="52" cy="-132" r="9" fill="#8a5533" ${line(6)}/>
  <path d="M52 -26 C100 -34 100 46 48 40" fill="none" stroke="${INK}" stroke-width="34" stroke-linecap="round"/>
  <path d="M52 -26 C100 -34 100 46 48 40" fill="none" stroke="${CREAM}" stroke-width="16" stroke-linecap="round"/>
  <path d="M-56 -58 H56 L48 52 Q46 68 30 68 H-30 Q-46 68 -48 52 Z" fill="${CREAM}" ${line()}/>
  <ellipse cx="0" cy="-58" rx="56" ry="14" fill="#8a5533" ${line()}/>
  <path d="M-18 -4 L-8 8 M-8 -4 L-18 8 M10 -4 L20 8 M20 -4 L10 8" ${line(7)}/>
  <path d="M-16 34 Q1 20 18 34" fill="none" ${line(7)}/>`;

const banana = `
  <path d="M-4 -18 C-46 -10 -86 4 -98 52 C-70 30 -44 26 -10 22 Z" fill="${YELLOW}" ${line()}/>
  <path d="M4 -18 C48 -14 90 -2 108 40 C76 24 48 24 12 22 Z" fill="${YELLOW}" ${line()}/>
  <path d="M-18 6 C-22 34 -20 58 -2 84 C10 54 20 34 18 6 Z" fill="#ffe785" ${line()}/>
  <path d="M-24 22 C-34 -14 -20 -50 -4 -66 L14 -62 C20 -40 34 -14 24 22 Q0 36 -24 22 Z" fill="${YELLOW}" ${line()}/>
  <path d="M-4 -66 L-6 -82 L10 -80 L14 -62 Z" fill="#8a5533" ${line(7)}/>`;

/** The boxing glove on its spring; it flies towards +x. */
const glove = `
  <path d="M-200 0 L-182 -24 L-158 24 L-134 -24 L-110 24 L-86 -24 L-62 0" fill="none" stroke="${INK}" stroke-width="26" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="M-200 0 L-182 -24 L-158 24 L-134 -24 L-110 24 L-86 -24 L-62 0" fill="none" stroke="#c9d3e6" stroke-width="11" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="M-34 -48 C-6 -86 74 -82 92 -32 C108 16 82 54 40 54 C14 54 -14 50 -34 44 Z" fill="${RED}" ${line()}/>
  <path d="M-34 14 C-10 -4 30 -8 50 8 C68 24 60 52 36 52 C22 52 18 40 4 40 C-12 40 -22 46 -34 46 Z" fill="${RED}" ${line()}/>
  <path d="M60 -30 C70 -20 74 -6 70 6" fill="none" ${line(7)}/>
  <rect x="-68" y="-46" width="38" height="92" rx="12" fill="${CREAM}" ${line()}/>
  <path d="M10 -52 C34 -60 58 -52 68 -32" fill="none" stroke="${WHITE}" stroke-width="10" stroke-linecap="round" opacity="0.8"/>`;

/** Chunky comic lettering: dark block behind, thick outline, a light edge on top. */
function word(id, text, x, y, size, width, turns, lifts, fill, depth) {
  const shape = `<text id="${id}" x="${x}" y="${y}" font-size="${size}" textLength="${width}" lengthAdjust="spacingAndGlyphs" text-anchor="middle" rotate="${turns}" dy="${lifts}">${text}</text>`;
  const copy = (attributes) => `<use href="#${id}" ${attributes}/>`;
  const block = [];
  for (let d = depth; d > 0; d -= 3) block.push(copy(`y="${d}" fill="${INK}" ${line(size * 0.14)}`));
  return {
    defs: shape,
    body: [
      ...block,
      // Light rim between outline and block, then outline and face.
      copy(`fill="${INK}" ${line(size * 0.14)}`),
      copy(`y="-6" fill="${WHITE}" ${line(size * 0.045)}`),
      copy(`fill="url(#${fill})" stroke="none"`),
    ].join(''),
  };
}

const gradient = (id, top, bottom) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0.35" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;

function svg(viewBox, label, words, body) {
  const [, , width, height] = viewBox.split(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}" role="img" aria-label="${label}">
<style>
@font-face { font-family: 'Lilita'; src: url(data:font/woff2;base64,${font}) format('woff2'); }
text { font-family: 'Lilita', 'Lilita One', sans-serif; }
.float, .punch, .pulse, .twinkle { transform-box: fill-box; transform-origin: center; }
.float { animation: float 3s ease-in-out infinite; }
.late { animation-delay: -1.5s; }
.punch { animation: punch 2.4s cubic-bezier(0.3, 1.6, 0.5, 1) infinite; }
.pulse { animation: pulse 4s ease-in-out infinite; }
.twinkle { animation: twinkle 1.6s ease-in-out infinite; }
@keyframes float { 50% { translate: 0 -12px; rotate: 5deg; } }
@keyframes punch { 0%, 55%, 100% { translate: 0 0; } 12% { translate: -22px 12px; } 24% { translate: 20px -11px; } }
@keyframes pulse { 50% { scale: 1.025; } }
@keyframes twinkle { 50% { scale: 0.6; rotate: 30deg; } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style>
<defs>
${gradient('white', WHITE, '#c9ecff')}${gradient('sun', '#ffe14d', ORANGE)}
${words.map((w) => w.defs).join('\n')}
</defs>
${body}
</svg>
`;
}

// ---------- Full emblem ----------
const top = word('cubicle', 'CUBICLE', 500, 318, 196, 690, '-8 4 -3 5 -4 3 7', '10 -14 -6 -3 4 8 14', 'white', 18);
const bottom = word('chaos', 'CHAOS', 500, 520, 272, 730, '-9 5 -4 6 9', '12 -12 -4 6 12', 'sun', 27);

const logo = svg('0 -24 1000 704', 'Cubicle Chaos', [top, bottom], `
<g class="float">${group(170, 205, -19, 1, partition(sticky(18, -30, 9, YELLOW)))}</g>
<g class="float late">${group(832, 232, 17, 1, partition(sticky(-14, 6, -11, PINK)))}</g>
<g class="float">${group(500, 560, 4, 0.8, partition(''))}</g>
<g class="pulse">
  <polygon points="${burst(500, 352, 430, 282, 15, 0.76, -1.5)}" fill="${PINK}" ${line(13)}/>
  <polygon points="${burst(500, 352, 330, 215, 13, 0.79, -1.2)}" fill="${PURPLE}" ${line(8)}/>
</g>
<g class="float late">${paper(398, 92, -24, 0.9)}</g>
<g class="float">${paper(884, 440, 28)}</g>
<g class="float late">${paper(92, 392, -36, 0.75)}</g>
<g class="punch">${group(812, 108, -31, 1.1, glove)}</g>
${top.body}
${bottom.body}
<g class="float">${group(202, 128, -24, 0.92, mug)}</g>
<g class="float late">${group(124, 580, -16, 0.86, banana)}</g>
<g class="twinkle">${star(960, 222, 32, YELLOW)}</g>
<g class="twinkle late">${star(600, 82, 28, WHITE)}</g>
<g class="twinkle">${star(824, 598, 31, WHITE)}</g>
<g class="twinkle late">${star(56, 280, 24, YELLOW)}</g>
`);

// ---------- One line ----------
const left = word('wcubicle', 'CUBICLE', 240, 124, 120, 400, '-7 4 -3 5 -4 3 6', '4 -8 -2 -2 4 4 4', 'white', 12);
const right = word('wchaos', 'CHAOS', 648, 124, 134, 352, '-7 4 -3 5 8', '4 -8 -2 4 6', 'sun', 15);
const wide = svg('0 0 1010 170', 'Cubicle Chaos', [left, right], `
<g class="pulse"><polygon points="${burst(914, 82, 90, 76, 10, 0.66, -1.4)}" fill="${PINK}" ${line(8)}/></g>
${left.body}
${right.body}
<g class="punch">${group(907, 80, -16, 0.6, glove.replace(/<path d="M-200[^>]*\/>\s*/g, ''))}</g>
`);

// ---------- Browser tab ----------
// The two C of the name in the colours of the lettering. Drawn as strokes instead of
// text, so they stay sharp and readable down to 16 pixels.
const letter = (x, y, turn, color) => {
  const arc = `M30 -34 A46 46 0 1 0 30 34`;
  const stroke = (paint, width, extra = '') => `<path d="${arc}" fill="none" stroke="${paint}" stroke-width="${width}" stroke-linecap="round"${extra}/>`;
  return group(x, y, turn, 1, stroke(INK, 56, ' transform="translate(0 9)"') + stroke(INK, 56) + stroke(color, 30));
};
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
<rect x="4" y="4" width="248" height="248" rx="56" fill="${PURPLE}" stroke="${INK}" stroke-width="8"/>
<polygon points="${burst(128, 128, 120, 120, 11, 0.76, -1.4)}" fill="${PINK}" ${line()}/>
${letter(98, 108, -10, WHITE)}
${letter(160, 146, 8, YELLOW)}
</svg>
`;

writeFileSync(at('assets/logo.svg'), logo);
writeFileSync(at('assets/logo-wide.svg'), wide);
writeFileSync(at('assets/icon.svg'), icon);
console.log(`logo.svg ${Math.round(logo.length / 1024)} KiB, logo-wide.svg ${Math.round(wide.length / 1024)} KiB`);
