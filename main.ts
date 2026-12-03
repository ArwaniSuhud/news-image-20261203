// news-image-20261203 — one image summing up Thursday 3 December 2026 world news.
// Procedural rasterizer + hand-rolled PNG encoder. Node 22 stdlib only, no network,
// fully deterministic: two runs write byte-identical files.
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const W = 1024;
const H = 1024;
const buf = new Uint8Array(W * H * 3);

type RGB = [number, number, number];

// ---- palette ----
const PAPER: RGB = [247, 243, 234];
const CREAM: RGB = [253, 250, 242];
const NAVY: RGB = [20, 38, 77];
const NAVY2: RGB = [28, 52, 102];
const RED: RGB = [179, 32, 44];
const GOLD: RGB = [232, 182, 76];
const GOLD_D: RGB = [196, 148, 44];
const WHITE: RGB = [255, 255, 255];
const INK: RGB = [24, 24, 28];
const SKIN: RGB = [232, 195, 154];
const SKIN_D: RGB = [214, 172, 128];
const HAIR_W: RGB = [244, 244, 240];
const OCEAN: RGB = [14, 58, 92];
const WAVE: RGB = [120, 190, 220];
const FOAM: RGB = [235, 246, 250];
const SAND: RGB = [217, 192, 138];
const SPACE: RGB = [11, 16, 48];
const MAROON: RGB = [91, 31, 42];
const GREEN: RGB = [46, 125, 70];
const TRAIN: RGB = [30, 74, 54];

// ---- pixel primitives ----
function setPx(x: number, y: number, c: RGB): void {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
  const i = (yi * W + xi) * 3;
  buf[i] = c[0];
  buf[i + 1] = c[1];
  buf[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * W + xx) * 3;
      buf[i] = c[0];
      buf[i + 1] = c[1];
      buf[i + 2] = c[2];
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) setPx(x, y, c);
    }
  }
}

function ring(cx: number, cy: number, rOuter: number, rInner: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(cx - rOuter));
  const x1 = Math.min(W - 1, Math.ceil(cx + rOuter));
  const y0 = Math.max(0, Math.floor(cy - rOuter));
  const y1 = Math.min(H - 1, Math.ceil(cy + rOuter));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 <= rOuter * rOuter && d2 >= rInner * rInner) setPx(x, y, c);
    }
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPx(x, y, c);
    }
  }
}

// Thick line drawn as a chain of discs — deterministic and simple.
function thickLine(x0: number, y0: number, x1: number, y1: number, r: number, c: RGB): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(x0 + dx * t, y0 + dy * t, r, c);
  }
}

// Scanline polygon fill. pts = flat [x0,y0,x1,y1,...].
function fillPoly(pts: number[], c: RGB): void {
  const n = pts.length / 2;
  let minY = H;
  let maxY = 0;
  for (let i = 0; i < n; i++) {
    const y = pts[i * 2 + 1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(H - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = pts[i * 2];
      const yA = pts[i * 2 + 1];
      const x1 = pts[j * 2];
      const yB = pts[j * 2 + 1];
      if ((yA <= y && yB > y) || (yB <= y && yA > y)) {
        xs.push(x0 + ((y - yA) / (yB - yA)) * (x1 - x0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k]));
      const xb = Math.min(W - 1, Math.floor(xs[k + 1]));
      for (let x = xa; x <= xb; x++) setPx(x, y, c);
    }
  }
}

// ---- 5x7 bitmap font (glyphs authored for this entry) ----
const FONT: Record<string, string[]> = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "0": [".###.", "#..##", "#.#.#", "##..#", "#...#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "...#.", "..#..", "..#..", "..#.."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
  ",": [".....", ".....", ".....", ".....", ".##..", ".##..", ".#..."],
  ":": [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."],
  "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  "'": ["..#..", "..#..", ".....", ".....", ".....", ".....", "....."],
  "/": ["....#", "....#", "...#.", "...#.", "..#..", ".#...", "#...."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  "%": ["#...#", "#..#.", "...#.", "..#..", ".#...", "#..#.", "#...#"],
  "(": ["...##", "..#..", ".#...", ".#...", ".#...", "..#..", "...##"],
  ")": ["##...", "..#..", "...#.", "...#.", "...#.", "..#..", "##..."],
  $: ["..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."],
  "&": [".###.", "#...#", "#...#", ".#.#.", "#.#..", "#.#.#", ".##.#"],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  "=": [".....", ".....", "#####", ".....", "#####", ".....", "....."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
};

function drawText(s: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    const g = FONT[ch] || FONT[" "];
    for (let r = 0; r < 7; r++) {
      const row = g[r];
      for (let col = 0; col < 5; col++) {
        if (row[col] === "#") {
          fillRect(cx + col * scale, y + r * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function textW(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}

function drawTextC(s: string, cx: number, y: number, scale: number, c: RGB): void {
  drawText(s, cx - Math.floor(textW(s, scale) / 2), y, scale, c);
}

// ---- masthead ----
function drawMasthead(): void {
  fillRect(0, 0, W, 96, NAVY);
  // small globe mark, left
  fillCircle(62, 48, 30, [64, 130, 180]);
  fillEllipse(52, 40, 12, 8, GREEN);
  fillEllipse(72, 58, 14, 7, GREEN);
  ring(62, 48, 30, 26, WHITE);
  fillEllipse(62, 48, 30, 12, [64, 130, 180]);
  fillRect(32, 46, 60, 3, [120, 190, 220]);
  drawText("WORLD NEWS", 302, 12, 7, WHITE);
  drawTextC("THURSDAY 3 DECEMBER 2026", 512, 66, 3, GOLD);
  fillRect(0, 92, W, 4, RED);
}

// ---- main story: Warren Buffett dies at 96 ----
function drawBuffettPortrait(cx: number): void {
  // suit shoulders
  fillPoly([cx - 118, 536, cx + 118, 536, cx + 92, 420, cx - 92, 420], NAVY2);
  // shirt + tie
  fillPoly([cx - 26, 420, cx + 26, 420, cx, 500], WHITE);
  fillPoly([cx - 11, 424, cx + 11, 424, cx + 14, 496, cx, 522, cx - 14, 496], RED);
  // neck
  fillRect(cx - 22, 372, 44, 52, SKIN_D);
  // ears
  fillCircle(cx - 88, 300, 14, SKIN);
  fillCircle(cx + 88, 300, 14, SKIN);
  // head
  fillEllipse(cx, 296, 88, 102, SKIN);
  // white hair: cap + side tufts
  fillEllipse(cx, 218, 90, 52, HAIR_W);
  fillEllipse(cx, 252, 84, 62, SKIN);
  fillCircle(cx - 82, 240, 20, HAIR_W);
  fillCircle(cx + 82, 240, 20, HAIR_W);
  fillEllipse(cx, 226, 88, 40, HAIR_W);
  fillEllipse(cx, 250, 80, 44, SKIN);
  // eyebrows
  thickLine(cx - 56, 268, cx - 24, 262, 4, HAIR_W);
  thickLine(cx + 24, 262, cx + 56, 268, 4, HAIR_W);
  // glasses
  ring(cx - 40, 296, 27, 22, INK);
  ring(cx + 40, 296, 27, 22, INK);
  thickLine(cx - 13, 296, cx + 13, 296, 3, INK);
  thickLine(cx - 67, 292, cx - 88, 296, 3, INK);
  thickLine(cx + 67, 292, cx + 88, 296, 3, INK);
  // eyes
  fillCircle(cx - 40, 298, 5, INK);
  fillCircle(cx + 40, 298, 5, INK);
  // nose + gentle smile
  thickLine(cx, 306, cx - 4, 336, 3, SKIN_D);
  thickLine(cx - 26, 356, cx, 366, 3, [150, 90, 70]);
  thickLine(cx, 366, cx + 26, 356, 3, [150, 90, 70]);
  // age lines on forehead
  thickLine(cx - 40, 246, cx + 40, 246, 2, SKIN_D);
}

function drawMainPanel(): void {
  fillRect(8, 104, 1008, 432, CREAM);
  // border
  fillRect(8, 104, 1008, 4, NAVY);
  fillRect(8, 532, 1008, 4, NAVY);
  fillRect(8, 104, 4, 432, NAVY);
  fillRect(1012, 104, 4, 432, NAVY);
  drawText("WARREN BUFFETT", 28, 132, 6, NAVY);
  drawText("DIES AT 96", 28, 182, 8, RED);
  fillRect(28, 248, 560, 5, GOLD);
  drawText("LEGENDARY INVESTOR AND BERKSHIRE", 28, 272, 2, INK);
  drawText("HATHAWAY CHAIRMAN DIES AGED 96", 28, 292, 2, INK);
  drawText("THE ORACLE OF OMAHA  1930 - 2026", 28, 326, 3, NAVY2);
  // rising bars: Berkshire's long climb
  const baseY = 500;
  const bars = [46, 78, 108, 142];
  for (let i = 0; i < 4; i++) {
    const bx = 44 + i * 74;
    fillRect(bx, baseY - bars[i], 52, bars[i], GREEN);
  }
  thickLine(40, baseY - 30, 330, baseY - 150, 4, GOLD_D);
  fillPoly([330, baseY - 150, 306, baseY - 138, 306, baseY - 158], GOLD_D);
  drawText("BERKSHIRE", 44, 508, 2, INK);
  // gold coins
  for (let i = 0; i < 3; i++) {
    const ccx = 420 + i * 62;
    fillCircle(ccx, 452, 26, GOLD);
    ring(ccx, 452, 26, 21, GOLD_D);
    drawText("$", ccx - 8, 438, 2, [120, 84, 10]);
  }
  drawText("A FORTUNE BUILT", 392, 500, 2, INK);
  drawText("ON PATIENCE", 392, 518, 2, INK);
  drawBuffettPortrait(822);
}

// ---- supporting panel frame ----
function panel(x: number, y: number, w: number, h: number, bg: RGB): void {
  fillRect(x, y, w, h, bg);
  fillRect(x, y, w, 3, WHITE);
  fillRect(x, y + h - 3, w, 3, WHITE);
  fillRect(x, y, 3, h, WHITE);
  fillRect(x + w - 3, y, 3, h, WHITE);
}

// Kim Jong Un arrives in Beijing by armored train
function drawKim(x: number, y: number): void {
  panel(x, y, 500, 228, RED);
  drawText("KIM IN BEIJING", x + 16, y + 14, 4, WHITE);
  drawText("KIM JONG UN ARRIVES BY ARMORED", x + 16, y + 50, 2, [255, 220, 210]);
  drawText("TRAIN FOR FIRST STATE VISIT IN 15 YEARS", x + 16, y + 68, 2, [255, 220, 210]);
  // Tiananmen-style gate silhouette in gold
  const gx = x + 330;
  const gy = y + 108;
  fillRect(gx, gy + 40, 130, 66, GOLD);
  fillRect(gx + 14, gy + 56, 18, 50, RED);
  fillRect(gx + 56, gy + 56, 18, 50, RED);
  fillRect(gx + 98, gy + 56, 18, 50, RED);
  fillPoly([gx - 8, gy + 42, gx + 138, gy + 42, gx + 122, gy + 14, gx + 8, gy + 14], GOLD_D);
  fillRect(gx + 58, gy - 6, 14, 22, GOLD);
  fillCircle(gx + 65, gy - 10, 6, GOLD);
  // armored train, bottom left
  const ty = y + 168;
  fillRect(x + 16, ty, 250, 44, TRAIN);
  fillRect(x + 16, ty, 250, 10, [20, 52, 38]);
  for (let i = 0; i < 4; i++) {
    fillRect(x + 30 + i * 56, ty + 16, 38, 20, [190, 220, 200]);
  }
  fillPoly([x + 266, ty, x + 296, ty + 12, x + 296, ty + 44, x + 266, ty + 44], [20, 52, 38]);
  fillRect(x + 276, ty + 14, 16, 18, [190, 220, 200]);
  fillCircle(x + 60, ty + 50, 9, INK);
  fillCircle(x + 140, ty + 50, 9, INK);
  fillCircle(x + 220, ty + 50, 9, INK);
  fillRect(x + 8, y + 222, 484, 4, [120, 20, 28]);
  // small red flag with stars on the train
  fillRect(x + 40, ty - 26, 4, 26, WHITE);
  fillPoly([x + 44, ty - 26, x + 84, ty - 18, x + 44, ty - 10], GOLD);
}

// Magnitude 7.5 quake near Alaska's Aleutian Islands, tsunami warning
function drawQuake(x: number, y: number): void {
  panel(x, y, 500, 228, OCEAN);
  drawText("ALASKA QUAKE 7.5", x + 16, y + 14, 4, WHITE);
  drawText("TSUNAMI WARNING AFTER HUGE QUAKE", x + 16, y + 50, 2, [200, 225, 240]);
  drawText("NEAR ALEUTIAN ISLANDS", x + 16, y + 68, 2, [200, 225, 240]);
  // warning triangle, top right
  const tx = x + 428;
  const ty = y + 8;
  fillPoly([tx + 34, ty, tx + 66, ty + 56, tx + 2, ty + 56], GOLD);
  fillRect(tx + 31, ty + 18, 6, 22, INK);
  fillRect(tx + 31, ty + 44, 6, 6, INK);
  // giant wave
  fillPoly(
    [x + 10, y + 226, x + 10, y + 150, x + 90, y + 118, x + 170, y + 138, x + 250, y + 104,
     x + 330, y + 122, x + 420, y + 100, x + 490, y + 126, x + 490, y + 226],
    WAVE
  );
  fillPoly(
    [x + 10, y + 226, x + 10, y + 176, x + 100, y + 150, x + 190, y + 168, x + 280, y + 138,
     x + 370, y + 156, x + 490, y + 140, x + 490, y + 226],
    [40, 110, 150]
  );
  // foam crest circles
  const crest: Array<[number, number, number]> = [
    [60, 128, 14], [150, 132, 11], [250, 112, 13], [340, 124, 11], [430, 108, 13], [480, 128, 10],
  ];
  for (const [fx, fy, fr] of crest) fillCircle(x + fx, y + fy, fr, FOAM);
  // cracked ground strip at the bottom
  fillRect(x + 10, y + 196, 480, 30, SAND);
  thickLine(x + 60, y + 196, x + 90, y + 214, 3, [90, 60, 30]);
  thickLine(x + 90, y + 214, x + 70, y + 226, 3, [90, 60, 30]);
  thickLine(x + 240, y + 196, x + 260, y + 212, 3, [90, 60, 30]);
  thickLine(x + 260, y + 212, x + 300, y + 226, 3, [90, 60, 30]);
  thickLine(x + 400, y + 196, x + 380, y + 216, 3, [90, 60, 30]);
}

// China tested a new space weapon in orbit in October, Pentagon says
function drawSpace(x: number, y: number): void {
  panel(x, y, 500, 228, SPACE);
  drawText("CHINA SPACE WEAPON", x + 16, y + 14, 4, WHITE);
  drawText("CHINA TESTED NEW SPACE WEAPON", x + 16, y + 50, 2, [200, 205, 240]);
  drawText("IN ORBIT IN OCTOBER, PENTAGON SAYS", x + 16, y + 68, 2, [200, 205, 240]);
  // stars (fixed positions, deterministic)
  const stars: Array<[number, number, number]> = [
    [30, 100, 2], [90, 116, 3], [150, 98, 2], [210, 120, 2], [300, 96, 3], [360, 118, 2],
    [430, 100, 3], [470, 122, 2], [60, 140, 2], [260, 132, 2], [400, 140, 2], [180, 146, 2],
  ];
  for (const [sx, sy, sr] of stars) fillCircle(x + sx, y + sy, sr, WHITE);
  // Earth arc, bottom left
  fillCircle(x + 90, y + 300, 110, [40, 110, 190]);
  fillEllipse(x + 60, y + 250, 34, 16, GREEN);
  fillEllipse(x + 120, y + 272, 26, 12, GREEN);
  fillEllipse(x + 40, y + 210, 40, 8, WHITE);
  fillEllipse(x + 110, y + 196, 34, 7, WHITE);
  // satellite, top right area
  const sx = x + 330;
  const sy = y + 108;
  fillRect(sx - 52, sy + 12, 34, 14, [60, 90, 160]);
  fillRect(sx + 34, sy + 12, 34, 14, [60, 90, 160]);
  fillRect(sx - 18, sy, 36, 38, GOLD);
  fillCircle(sx + 18, sy + 8, 10, [200, 210, 230]);
  thickLine(sx - 8, sy + 38, sx - 30, sy + 62, 2, WHITE);
  // red laser beams down toward Earth
  thickLine(sx - 4, sy + 38, x + 150, y + 210, 4, RED);
  thickLine(sx + 6, sy + 38, x + 190, y + 214, 3, [255, 90, 90]);
  // impact flash on Earth
  fillCircle(x + 168, y + 212, 10, GOLD);
  fillCircle(x + 168, y + 212, 5, WHITE);
}

// Michael Caine dies at 93
function drawCaine(x: number, y: number): void {
  panel(x, y, 500, 228, MAROON);
  drawText("MICHAEL CAINE", x + 16, y + 14, 4, WHITE);
  drawText("DIES AT 93", x + 16, y + 48, 4, GOLD);
  drawText("BELOVED BRITISH ACTOR, TWO-TIME", x + 16, y + 86, 2, [240, 210, 210]);
  drawText("OSCAR WINNER, DIES AGED 93", x + 16, y + 104, 2, [240, 210, 210]);
  // film camera, bottom right
  const cx = x + 330;
  const cy = y + 140;
  fillRect(cx, cy, 120, 62, INK);
  fillRect(cx + 120, cy + 12, 26, 26, INK);
  ring(cx + 133, cy + 25, 14, 9, [160, 160, 170]);
  fillCircle(cx + 133, cy + 25, 6, [90, 140, 200]);
  fillCircle(cx + 22, cy - 26, 22, [60, 60, 70]);
  ring(cx + 22, cy - 26, 22, 17, [200, 200, 210]);
  fillCircle(cx + 22, cy - 26, 5, [200, 200, 210]);
  fillCircle(cx + 78, cy - 26, 22, [60, 60, 70]);
  ring(cx + 78, cy - 26, 22, 17, [200, 200, 210]);
  fillCircle(cx + 78, cy - 26, 5, [200, 200, 210]);
  thickLine(cx + 10, cy + 62, cx + 30, cy + 88, 4, INK);
  thickLine(cx + 90, cy + 62, cx + 70, cy + 88, 4, INK);
  // clapperboard, bottom left
  const bx = x + 20;
  const by = y + 138;
  fillRect(bx, by, 150, 70, [30, 30, 36]);
  for (let i = 0; i < 4; i++) {
    fillPoly([bx + i * 40, by, bx + i * 40 + 20, by, bx + i * 40, by + 22, bx + i * 40 - 20, by + 22], WHITE);
  }
  fillRect(bx, by + 22, 150, 4, WHITE);
  drawText("3 DEC 2026", bx + 12, by + 36, 2, WHITE);
  // film strip along the panel bottom
  fillRect(x + 10, y + 214, 480, 12, INK);
  for (let i = 0; i < 12; i++) {
    fillRect(x + 22 + i * 40, y + 216, 18, 8, [220, 220, 225]);
  }
}

// ---- PNG encoder (own CRC32 + zlib deflate, no dependencies) ----
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePNG(): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // raw scanlines, filter byte 0 per row
  const raw = new Uint8Array(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    raw.set(buf.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// ---- compose the front page ----
function main(): void {
  fillRect(0, 0, W, H, PAPER);
  drawMasthead();
  drawMainPanel();
  drawKim(8, 544);
  drawQuake(516, 544);
  drawSpace(8, 780);
  drawCaine(516, 780);
  // thin outer frame
  fillRect(0, 0, W, 3, NAVY);
  fillRect(0, H - 3, W, 3, NAVY);
  fillRect(0, 0, 3, H, NAVY);
  fillRect(W - 3, 0, 3, H, NAVY);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "entry.png"), encodePNG());
}

main();
