/* moth-lantern · Set
   Pose grey mannequins and props on a 3D set, frame a shot with a camera, and save the shot to Google Drive:
   moth-lantern/<proj>/set/<scene>/scene.json                    the set (people, props, cameras, light)
   moth-lantern/<proj>/set/<scene>/shots/<NN name>/shot.png      grey render, exactly what the camera saw
                                                  /colour.png    same picture in flat colours from each person's Look (hair, beard, outfit)
                                                  /depth.png     depth map (white = near, inverse depth, floor included)
                                                  /pose.png      OpenPose skeletons (COCO-18 colours)
                                                  /shot.json     camera, who is in frame and where, notes, the whole set
   Claude renders the 2D panel from these and saves it in the same folder as render*.png; the shot strip shows it. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';

const GREY = 0xbababa, PROP_GREY = 0x9e9e9e, FLOOR = 0xd0d0d0, SKY = 0xe9e9e9, SEL = 0x2f64d6;
const DEG = Math.PI / 180;
const ASPECTS = [['2:3', 'Tall 2:3', 2 / 3], ['3:4', 'Portrait 3:4', 3 / 4], ['9:16', 'Strip 9:16', 9 / 16], ['1:1', 'Square', 1], ['4:3', 'Landscape 4:3', 4 / 3], ['3:2', 'Wide 3:2', 3 / 2], ['16:9', 'Wide 16:9', 16 / 9], ['2.39:1', 'Cinema 2.39', 2.39]];
const SHOT_LONG = 1536;

/* ---------- mannequin ---------- */
// key, parent, offset (m, for a 1.70 m adult), label
const JOINTS = [
  ['hips', null, [0, 0.95, 0], 'Hips'],
  ['chest', 'hips', [0, 0.1, 0], 'Spine'],
  ['neck', 'chest', [0, 0.4, 0], 'Neck'],
  ['head', 'neck', [0, 0.07, 0], 'Head'],
  ['armL', 'chest', [0.2, 0.35, 0], 'Left shoulder'],
  ['foreL', 'armL', [0, -0.28, 0], 'Left elbow'],
  ['handL', 'foreL', [0, -0.25, 0], 'Left wrist'],
  ['armR', 'chest', [-0.2, 0.35, 0], 'Right shoulder'],
  ['foreR', 'armR', [0, -0.28, 0], 'Right elbow'],
  ['handR', 'foreR', [0, -0.25, 0], 'Right wrist'],
  ['legL', 'hips', [0.1, -0.05, 0], 'Left hip'],
  ['shinL', 'legL', [0, -0.43, 0], 'Left knee'],
  ['footL', 'shinL', [0, -0.43, 0], 'Left ankle'],
  ['legR', 'hips', [-0.1, -0.05, 0], 'Right hip'],
  ['shinR', 'legR', [0, -0.43, 0], 'Right knee'],
  ['footR', 'shinR', [0, -0.43, 0], 'Right ankle']
];
const JLABEL = Object.fromEntries(JOINTS.map(j => [j[0], j[3]]));
const cap = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 12);
// smooth tapered limb from its joint (y = 0) down to the next joint (y = -len): rounded ends overlap the
// neighbouring part so a bent elbow/knee stays one continuous shape, plus a soft muscle bulge (peak at t = at)
function limb(r0, r1, len, bulge = 0.1, at = 0.4) {
  const pts = [], V = (x, y) => pts.push(new THREE.Vector2(Math.max(x, 0.0001), y));
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI / 2; V(r1 * Math.cos(a), -len + r1 * Math.sin(a) * 0.9); }
  for (let i = 15; i >= 1; i--) { const t = i / 16, k = t < at ? t / at : (1 - t) / (1 - at); V((r0 + (r1 - r0) * t) * (1 + bulge * Math.sin(k * Math.PI / 2) ** 2), -t * len); }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; V(r0 * Math.cos(a), r0 * Math.sin(a) * 0.9); }
  return new THREE.LatheGeometry(pts, 20);
}
// joint, geometry, position, rotation, scale; b = scales with build
const PARTS = [
  ['hips', () => cap(0.1, 0.14), [0, -0.01, 0], [0, 0, Math.PI / 2], [1, 1, 0.85], 1],
  ['chest', () => cap(0.13, 0.2), [0, 0.2, 0], [0, 0, 0], [1.25, 1, 0.72], 1],
  ['neck', () => new THREE.CylinderGeometry(0.045, 0.05, 0.1, 10), [0, 0.03, 0], [0, 0, 0], [1, 1, 1], 1],
  ['head', () => new THREE.SphereGeometry(0.105, 20, 16), [0, 0.11, 0], [0, 0, 0], [0.92, 1.12, 1], 0],
  ['head', () => new THREE.ConeGeometry(0.022, 0.05, 8), [0, 0.1, 0.105], [Math.PI / 2, 0, 0], [1, 1, 1], 0],
  ['armL', () => limb(0.056, 0.042, 0.28, 0.14), [0, 0, 0], [0, 0, 0], [1, 1, 0.95], 1],
  ['foreL', () => limb(0.045, 0.031, 0.25, 0.12, 0.35), [0, 0, 0], [0, 0, 0], [1, 1, 0.9], 1],
  ['handL', () => cap(0.035, 0.06), [0, -0.07, 0], [0, 0, 0], [1, 1, 0.55], 1],
  ['armR', () => limb(0.056, 0.042, 0.28, 0.14), [0, 0, 0], [0, 0, 0], [1, 1, 0.95], 1],
  ['foreR', () => limb(0.045, 0.031, 0.25, 0.12, 0.35), [0, 0, 0], [0, 0, 0], [1, 1, 0.9], 1],
  ['handR', () => cap(0.035, 0.06), [0, -0.07, 0], [0, 0, 0], [1, 1, 0.55], 1],
  ['legL', () => limb(0.088, 0.055, 0.43, 0.08), [0, 0, 0], [0, 0, 0], [1, 1, 1], 1],
  ['shinL', () => limb(0.056, 0.036, 0.43, 0.2, 0.3), [0, 0, 0], [0, 0, 0], [1, 1, 1], 1],
  ['footL', () => new THREE.BoxGeometry(0.09, 0.06, 0.23), [0, -0.04, 0.06], [0, 0, 0], [1, 1, 1], 1],
  ['legR', () => limb(0.088, 0.055, 0.43, 0.08), [0, 0, 0], [0, 0, 0], [1, 1, 1], 1],
  ['shinR', () => limb(0.056, 0.036, 0.43, 0.2, 0.3), [0, 0, 0], [0, 0, 0], [1, 1, 1], 1],
  ['footR', () => new THREE.BoxGeometry(0.09, 0.06, 0.23), [0, -0.04, 0.06], [0, 0, 0], [1, 1, 1], 1]
];
// face markers for the pose picture (on the head joint)
const FACE = { nose: [0, 0.1, 0.125], eyeL: [0.04, 0.135, 0.09], eyeR: [-0.04, 0.135, 0.09], earL: [0.1, 0.11, 0], earR: [-0.1, 0.11, 0] };
// which colour of the Look each body part takes in colour.png
const PART_OF = { hips: 'legs', chest: 'torso', neck: 'skin', head: 'skin', armL: 'top', foreL: 'top', handL: 'skin', armR: 'top', foreR: 'top', handR: 'skin', legL: 'legs', shinL: 'legs', footL: 'shoes', legR: 'legs', shinR: 'legs', footR: 'shoes' };
// Look: shapes (seen in the grey view too) + flat colours (only in colour.png), so the stand-in already resembles the character
const LOOK_DEFAULT = { hair: 'short', beard: 'none', front: false, skin: '#d9a47e', hairC: '#3b2b22', top: '#e6e4de', torso: '#e6e4de', legs: '#3d4352', shoes: '#2b2622' };
const HAIRS = [['none', 'Bald'], ['short', 'Short'], ['ponytail', 'Low ponytail'], ['bun', 'Bun'], ['long', 'Long']];
const BEARDS = [['none', 'None'], ['short', 'Short'], ['bushy', 'Bushy'], ['long', 'Long']];
const LOOK_COLS = [['skin', 'Skin'], ['hairC', 'Hair / beard'], ['top', 'Sleeves / shirt'], ['torso', 'Body (vest, jacket)'], ['legs', 'Legs'], ['shoes', 'Shoes']];
const COL_FLOOR = 0x8a5a36, COL_WALL = 0xcdb48e, COL_PROP = 0x9a7a58, COL_TIE = 0x1c1c1f;

const POSES = [
  ['stand', 'Stand', { armL: [0, 0, 0.12], armR: [0, 0, -0.12], foreL: [-0.1, 0, 0], foreR: [-0.1, 0, 0] }],
  ['walk', 'Walk', { legL: [-0.4, 0, 0], shinL: [0.15, 0, 0], legR: [0.35, 0, 0], shinR: [0.35, 0, 0], armL: [0.35, 0, 0.1], armR: [-0.35, 0, -0.1], foreL: [-0.2, 0, 0], foreR: [-0.35, 0, 0] }],
  ['run', 'Run', { chest: [0.25, 0, 0], head: [-0.15, 0, 0], legL: [-1.1, 0, 0], shinL: [1.2, 0, 0], legR: [0.6, 0, 0], shinR: [1.4, 0, 0], armR: [-0.9, 0, -0.1], foreR: [-1.4, 0, 0], armL: [0.7, 0, 0.1], foreL: [-1.3, 0, 0] }],
  ['sit', 'Sit', { legL: [-1.5, 0, 0.05], shinL: [1.5, 0, 0], legR: [-1.5, 0, -0.05], shinR: [1.5, 0, 0], armL: [-0.4, 0, 0.1], foreL: [-0.9, 0, 0], armR: [-0.4, 0, -0.1], foreR: [-0.9, 0, 0] }],
  ['kneel', 'Kneel', { legR: [0, 0, 0], shinR: [1.55, 0, 0], footR: [0.5, 0, 0], legL: [-1.45, 0, 0], shinL: [1.45, 0, 0], armL: [-0.3, 0, 0.1], foreL: [-0.6, 0, 0], armR: [0, 0, -0.1], foreR: [-0.2, 0, 0] }],
  ['point', 'Point', { armL: [0, 0, 0.12], foreL: [-0.1, 0, 0], armR: [-1.45, 0, -0.1], foreR: [-0.05, 0, 0], head: [0, -0.25, 0], chest: [0, -0.15, 0] }],
  ['wave', 'Wave', { armL: [0, 0, 0.12], foreL: [-0.1, 0, 0], armR: [0, 0, -2.5], foreR: [0, 0, -0.5], head: [0.05, 0, 0.08] }],
  ['fight', 'Fight stance', { chest: [0.1, 0.35, 0], head: [0, -0.3, 0], legL: [-0.3, 0, 0.25], legR: [0.3, 0, -0.25], shinL: [0.3, 0, 0], shinR: [0.4, 0, 0], armL: [-0.6, 0, 0.3], foreL: [-1.8, 0, 0], armR: [-0.3, 0, -0.3], foreR: [-1.9, 0, 0] }],
  ['lie', 'Lie down', { armL: [0, 0, 0.2], armR: [0, 0, -0.2] }, [-Math.PI / 2, 0, 0]]
];

/* ---------- props ---------- */
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, s) => new THREE.CylinderGeometry(r, r, h, s || 20);
const PROPS = {
  box: ['Box (1 m)', [[box(1, 1, 1), [0, 0.5, 0]]]],
  table: ['Table', [[box(1.2, 0.05, 0.7), [0, 0.74, 0]], [box(0.05, 0.72, 0.05), [0.55, 0.36, 0.3]], [box(0.05, 0.72, 0.05), [-0.55, 0.36, 0.3]], [box(0.05, 0.72, 0.05), [0.55, 0.36, -0.3]], [box(0.05, 0.72, 0.05), [-0.55, 0.36, -0.3]]]],
  chair: ['Chair', [[box(0.45, 0.05, 0.45), [0, 0.45, 0]], [box(0.04, 0.45, 0.04), [0.2, 0.225, 0.2]], [box(0.04, 0.45, 0.04), [-0.2, 0.225, 0.2]], [box(0.04, 0.9, 0.04), [0.2, 0.45, -0.2]], [box(0.04, 0.9, 0.04), [-0.2, 0.45, -0.2]], [box(0.44, 0.35, 0.03), [0, 0.72, -0.2]]]],
  stool: ['Stool', [[cyl(0.18, 0.05), [0, 0.7, 0]], [cyl(0.03, 0.68, 8), [0, 0.34, 0]], [cyl(0.2, 0.03), [0, 0.015, 0]]]],
  counter: ['Counter', [[box(2, 1, 0.6), [0, 0.5, 0]], [box(2.06, 0.05, 0.66), [0, 1.025, 0]]]],
  shelf: ['Shelf', [[box(1.2, 0.04, 0.35), [0, 0.02, 0]], [box(1.2, 0.04, 0.35), [0, 0.6, 0]], [box(1.2, 0.04, 0.35), [0, 1.2, 0]], [box(1.2, 0.04, 0.35), [0, 1.8, 0]], [box(0.04, 1.82, 0.35), [0.58, 0.91, 0]], [box(0.04, 1.82, 0.35), [-0.58, 0.91, 0]]]],
  bed: ['Bed', [[box(1, 0.4, 2), [0, 0.2, 0]], [box(1, 0.6, 0.06), [0, 0.3, -0.97]], [box(0.6, 0.12, 0.35), [0, 0.46, -0.72]]]],
  wall: ['Wall (4 m)', [[box(4, 2.8, 0.12), [0, 1.4, 0]]]],
  door: ['Door', [[box(0.1, 2.15, 0.15), [0.5, 1.075, 0]], [box(0.1, 2.15, 0.15), [-0.5, 1.075, 0]], [box(1.1, 0.12, 0.15), [0, 2.21, 0]], [box(0.88, 2.1, 0.05), [0, 1.05, 0]], [cyl(0.03, 0.06, 10), [0.33, 1.0, 0.05], [Math.PI / 2, 0, 0]]]],
  window: ['Window', [[box(1.2, 0.08, 0.15), [0, 0.9, 0]], [box(1.2, 0.08, 0.15), [0, 2.1, 0]], [box(0.08, 1.28, 0.15), [0.56, 1.5, 0]], [box(0.08, 1.28, 0.15), [-0.56, 1.5, 0]], [box(0.04, 1.12, 0.06), [0, 1.5, 0]], [box(1.06, 0.04, 0.06), [0, 1.5, 0]]]],
  pillar: ['Pillar', [[cyl(0.2, 3), [0, 1.5, 0]]]],
  stairs: ['Stairs', [0, 1, 2, 3, 4].map(i => [box(1.2, 0.18 * (i + 1), 0.3), [0, 0.09 * (i + 1), -0.3 * i]])],
  cup: ['Cup', [[new THREE.CylinderGeometry(0.045, 0.035, 0.1, 16), [0, 0.05, 0]]]],
  sword: ['Sword', [[box(0.05, 0.8, 0.012), [0, 0.6, 0]], [box(0.22, 0.03, 0.05), [0, 0.185, 0]], [cyl(0.016, 0.16, 8), [0, 0.09, 0]]]],
  tree: ['Tree', [[cyl(0.15, 2, 10), [0, 1, 0]], [new THREE.SphereGeometry(1.1, 16, 12), [0, 2.6, 0]]]],
  rock: ['Rock', [[new THREE.DodecahedronGeometry(0.5), [0, 0.32, 0], [0, 0, 0], [1, 0.7, 1]]]],
  ball: ['Sphere', [[new THREE.SphereGeometry(0.5, 24, 16), [0, 0.5, 0]]]],
  cylinder: ['Cylinder', [[cyl(0.5, 1), [0, 0.5, 0]]]]
};

/* ---------- OpenPose (COCO-18) ---------- */
const OP_KEYS = ['nose', 'neck', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'legR', 'shinR', 'footR', 'legL', 'shinL', 'footL', 'eyeR', 'eyeL', 'earR', 'earL'];
const OP_LIMBS = [[1, 2], [1, 5], [2, 3], [3, 4], [5, 6], [6, 7], [1, 8], [8, 9], [9, 10], [1, 11], [11, 12], [12, 13], [1, 0], [0, 14], [14, 16], [0, 15], [15, 17]];
const OP_COL = [[255, 0, 0], [255, 85, 0], [255, 170, 0], [255, 255, 0], [170, 255, 0], [85, 255, 0], [0, 255, 0], [0, 255, 85], [0, 255, 170], [0, 255, 255], [0, 170, 255], [0, 85, 255], [0, 0, 255], [85, 0, 255], [170, 0, 255], [255, 0, 255], [255, 0, 170], [255, 0, 85]];

const r4 = v => Math.round(v * 10000) / 10000;
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clean = s => String(s || '').replace(/[\\/:*?"<>|#]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const pad2 = n => String(n).padStart(2, '0');

const CSS = `
.setv { display: flex; flex-direction: column; gap: 8px; height: 100%; min-height: 0; }
.setv .btn { min-height: 38px; padding: 0 11px; }
.setv .sbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; flex: none; }
.setv .sbar .sep { width: 1px; height: 26px; background: var(--line); margin: 0 2px; }
.setv .sbar label { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
.setv .sbar input[type=range] { width: 110px; }
.setv .sbar .val { min-width: 42px; font: 12px ui-monospace, Consolas, monospace; color: var(--fg); }
.setv .sbar select, .setv .sins select { min-height: 38px; border: 1px solid var(--line); border-radius: 8px; padding: 0 8px; background: var(--panel); color: inherit; font: inherit; font-size: 14px; max-width: 220px; }
.setv .sstat { color: var(--muted); font: 12px ui-monospace, Consolas, monospace; }
.setv .sins .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 8px; margin: 6px 0; }
.setv .sins .cols label { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
.setv .sins .cols input[type=color] { width: 30px; height: 26px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: none; flex: none; }
.setv .sstat.err { color: var(--danger); }
.setv .smain { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 8px; }
.setv .svp { position: relative; min-height: 0; min-width: 0; background: #23252a; border-radius: 10px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.setv .svp canvas { display: block; touch-action: none; }
.setv .thirds { position: absolute; pointer-events: none; outline: 1px solid rgba(255,255,255,.55); background:
  linear-gradient(to right, transparent calc(33.333% - .5px), rgba(255,255,255,.35) calc(33.333% - .5px), rgba(255,255,255,.35) calc(33.333% + .5px), transparent calc(33.333% + .5px), transparent calc(66.666% - .5px), rgba(255,255,255,.35) calc(66.666% - .5px), rgba(255,255,255,.35) calc(66.666% + .5px), transparent calc(66.666% + .5px)),
  linear-gradient(to bottom, transparent calc(33.333% - .5px), rgba(255,255,255,.35) calc(33.333% - .5px), rgba(255,255,255,.35) calc(33.333% + .5px), transparent calc(33.333% + .5px), transparent calc(66.666% - .5px), rgba(255,255,255,.35) calc(66.666% - .5px), rgba(255,255,255,.35) calc(66.666% + .5px), transparent calc(66.666% + .5px)); }
.setv .thirds[hidden] { display: none; }
.setv .vptag { position: absolute; left: 10px; top: 8px; color: #fff; background: rgba(0,0,0,.45); padding: 3px 8px; border-radius: 6px; font: 12px ui-monospace, Consolas, monospace; pointer-events: none; }
.setv .sins { overflow: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); padding: 10px 12px; min-height: 0; }
.setv .sins h3 { margin: 4px 0 8px; font: 600 15px var(--font-display); }
.setv .sins h4 { margin: 14px 0 6px; font: 600 11px ui-monospace, Consolas, monospace; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); }
.setv .sins .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
.setv .sins .row label { color: var(--muted); font-size: 13px; min-width: 52px; }
.setv .sins input[type=text] { flex: 1; min-width: 0; min-height: 36px; box-sizing: border-box; border: 1px solid var(--line); border-radius: 8px; padding: 0 10px; background: var(--bg); color: inherit; font: inherit; }
.setv .sins input[type=range] { flex: 1; min-width: 80px; }
.setv .sins .val { font: 12px ui-monospace, Consolas, monospace; min-width: 48px; text-align: right; }
.setv .sins .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 6px; }
.setv .sins .grid .btn { justify-content: center; min-height: 36px; padding: 0 6px; font-size: 13px; }
.setv .sins .list .btn { width: 100%; justify-content: flex-start; margin-bottom: 4px; min-height: 34px; }
.setv .sins p { color: var(--muted); margin: 6px 0; line-height: 1.45; }
.setv .btn.danger.armed { background: var(--danger); border-color: var(--danger); color: #fff; }
.setv .sshots { display: flex; gap: 8px; overflow-x: auto; flex: none; padding-bottom: 2px; }
.setv .sshots:empty { display: none; }
.setv .shot { flex: none; width: 116px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); padding: 4px; cursor: pointer; text-align: left; color: inherit; font: inherit; }
.setv .shot .im { width: 106px; height: 74px; background: #ddd center / contain no-repeat; border-radius: 5px; display: block; }
.setv .shot b { display: block; font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 3px; }
.setv .shot i { font-style: normal; font-size: 11px; color: var(--muted); }
.setv .shot i.done { color: #3f9b72; font-weight: 700; }
.setx { position: fixed; inset: 0; z-index: 60; background: rgba(10,11,14,.6); display: flex; align-items: center; justify-content: center; padding: 16px; }
.setx .box { background: var(--panel); color: var(--fg); border-radius: 12px; padding: 16px; width: min(560px, 100%); max-height: 92vh; overflow: auto; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px; }
.setx .box.wide { width: min(980px, 100%); }
.setx h3 { margin: 0; font: 600 17px var(--font-display); }
.setx label { display: flex; flex-direction: column; gap: 4px; color: var(--muted); font-size: 13px; }
.setx input, .setx textarea { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; background: var(--bg); color: var(--fg); font: inherit; font-size: 15px; }
.setx textarea { min-height: 90px; resize: vertical; }
.setx .acts { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.setx .tabs2 { display: flex; flex-wrap: wrap; gap: 6px; }
.setx .box > * { flex: none; }
.setx .pic { background: #111; border-radius: 8px; display: flex; align-items: center; justify-content: center; min-height: 200px; }
.setx .pic img { max-width: 100%; max-height: 56vh; display: block; }
.setx pre { white-space: pre-wrap; font: 12px ui-monospace, Consolas, monospace; color: var(--muted); margin: 0; background: var(--bg); padding: 8px; border-radius: 8px; }
.setx .btn.danger.armed { background: var(--danger); border-color: var(--danger); color: #fff; }
@media (max-width: 860px) {
  .setv .smain { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(280px, 1fr) auto; }
  .setv .sins { max-height: 34vh; }
}
`;

export function makeSet(root, B) {
  if (!document.getElementById('set-css')) { const st = document.createElement('style'); st.id = 'set-css'; st.textContent = CSS; document.head.appendChild(st); }
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const bt = (text, cls, title) => { const b = mk('button', cls || 'btn', text); b.type = 'button'; if (title) b.title = title; return b; };
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  root.innerHTML = '';
  const wrap = mk('div', 'setv'), bar1 = mk('div', 'sbar'), bar2 = mk('div', 'sbar'), main = mk('div', 'smain'), vp = mk('div', 'svp'), ins = mk('div', 'sins'), shotsEl = mk('div', 'sshots');
  const thirds = mk('div', 'thirds'), vptag = mk('div', 'vptag');
  main.append(vp, ins); wrap.append(bar1, bar2, main, shotsEl); root.appendChild(wrap);

  /* ---------- three ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  vp.append(renderer.domElement, thirds, vptag);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(SKY);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.15); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.5, far: 40 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: FLOOR, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(40, 40, 0x8c8c8c, 0xb4b4b4); grid.position.y = 0.002; scene.add(grid);

  const workCam = new THREE.PerspectiveCamera(45, 1, 0.05, 300);
  const shotCam = new THREE.PerspectiveCamera(40, 2 / 3, 0.05, 300);
  const workCtl = new OrbitControls(workCam, renderer.domElement), shotCtl = new OrbitControls(shotCam, renderer.domElement);
  [workCtl, shotCtl].forEach(c => { c.enableDamping = false; c.screenSpacePanning = true; c.maxPolarAngle = Math.PI * 0.98; });
  // the shot camera drawn in the work view: a short copy of it, so the outline stops 1.6 m in front of the lens
  const camViz = new THREE.PerspectiveCamera(40, 2 / 3, 0.05, 1.6), camHelper = new THREE.CameraHelper(camViz); scene.add(camViz, camHelper);
  const tc = new TransformControls(workCam, renderer.domElement); tc.setSize(0.8); scene.add(tc);

  let mode = 'work', lens = 35, roll = 0, aspectKey = '2:3', light = { az: 40, el: 55 };
  let figs = [], props = [], sel = null, tmode = 'translate';
  let pj = null, sceneName = null, sceneFile = null, sceneList = [], shots = [], chars = [], dirty = false, saveTimer = null, saving = Promise.resolve(true), loadTok = 0;
  const undoS = [], redoS = [];

  function aspect() { return (ASPECTS.find(a => a[0] === aspectKey) || ASPECTS[0])[2]; }
  function applyLens() { shotCam.aspect = aspect(); shotCam.setFocalLength(lens); shotCam.updateProjectionMatrix(); }
  function applyLight() {
    const az = light.az * DEG, el = light.el * DEG, d = 14;
    sun.position.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d); sun.target.position.set(0, 0, 0);
  }
  function syncShotCam() {
    shotCtl.update(); shotCam.rotateZ(-roll * DEG);
    camViz.position.copy(shotCam.position); camViz.quaternion.copy(shotCam.quaternion); camViz.fov = shotCam.fov; camViz.aspect = shotCam.aspect; camViz.updateProjectionMatrix(); camViz.updateMatrixWorld(); camHelper.update();
  }

  /* ---------- figures ---------- */
  function labelSprite(text) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d');
    x.font = '600 44px Inter, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const w = Math.min(500, x.measureText(text).width + 40);
    x.fillStyle = 'rgba(30,32,38,.78)'; x.beginPath(); x.roundRect((512 - w) / 2, 14, w, 68, 34); x.fill();
    x.fillStyle = '#fff'; x.fillText(text, 256, 49);
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, depthTest: false, transparent: true })); s.scale.set(0.8, 0.15, 1); s.renderOrder = 10; s.userData.helper = true;
    return s;
  }
  function makeFigure(o) {
    const F = { kind: 'fig', id: o.id || uid('f'), name: o.name || 'Person', charId: o.charId || '', h: o.h || 1.7, b: o.b || 1, pose: o.pose || '', root: new THREE.Group(), joints: {}, meshes: [], marks: {}, label: null, look: Object.assign({}, LOOK_DEFAULT, o.look || {}) };
    F.root.rotation.order = 'YXZ';
    F.mat = new THREE.MeshStandardMaterial({ color: GREY, roughness: 0.85 });
    JOINTS.forEach(([k, p, off]) => { const g = new THREE.Group(); g.position.fromArray(off); g.userData.base = off.slice(); F.joints[k] = g; (p ? F.joints[p] : F.root).add(g); });
    PARTS.forEach(([k, geo, pos, rot, scl, b]) => {
      const m = new THREE.Mesh(geo(), F.mat); m.position.fromArray(pos); m.rotation.set(rot[0], rot[1], rot[2]); m.castShadow = true; m.receiveShadow = true;
      m.userData.base = scl; m.userData.build = b; m.userData.part = PART_OF[k]; m.userData.pick = { fig: F, joint: k }; F.joints[k].add(m); F.meshes.push(m);
    });
    buildLook(F);
    Object.keys(FACE).forEach(k => { const g = new THREE.Object3D(); g.position.fromArray(FACE[k]); F.joints.head.add(g); F.marks[k] = g; });
    F.label = labelSprite(F.name); F.label.position.set(0, 2.0, 0); F.root.add(F.label);
    if (o.pos) F.root.position.fromArray(o.pos);
    if (o.rot) F.root.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
    applyBuild(F); applyPose(F, o.joints || {});
    scene.add(F.root); figs.push(F); return F;
  }
  function applyBuild(F) {
    F.root.scale.setScalar(F.h / 1.7);
    ['armL', 'armR', 'legL', 'legR'].forEach(k => { const g = F.joints[k]; g.position.x = g.userData.base[0] * F.b; });
    F.meshes.forEach(m => { const s = m.userData.base, b = m.userData.build ? F.b : 1; m.scale.set(s[0] * b, s[1], s[2] * b); if (m.userData.zb != null) m.position.z = m.userData.zb * F.b; });
  }
  // hair, beard and the shirt front: extra shapes on the head / chest joints, rebuilt when the Look changes
  function buildLook(F) {
    F.meshes = F.meshes.filter(m => { if (!m.userData.look) return true; m.parent.remove(m); m.geometry.dispose(); return false; });
    const L = F.look, add = (k, geo, pos, rot, scl, part, opts) => {
      const m = new THREE.Mesh(geo, F.mat); m.position.fromArray(pos); if (rot) m.rotation.set(rot[0], rot[1], rot[2]); m.castShadow = true; m.receiveShadow = true;
      m.userData = Object.assign({ base: scl || [1, 1, 1], build: 0, part, look: true, pick: { fig: F, joint: k } }, opts || {});
      if (m.userData.colourOnly) m.visible = false;
      F.joints[k].add(m); F.meshes.push(m);
    };
    if (L.hair !== 'none') add('head', new THREE.SphereGeometry(0.113, 20, 12, 0, Math.PI * 2, 0, 1.8), [0, 0.112, -0.01], [-0.45, 0, 0], [0.95, 1.12, 1.04], 'hairC');
    if (L.hair === 'ponytail') add('head', cap(0.03, 0.17), [0, 0.0, -0.12], [0.3, 0, 0], [1, 1, 0.8], 'hairC');
    if (L.hair === 'bun') add('head', new THREE.SphereGeometry(0.048, 14, 10), [0, 0.2, -0.07], null, [1, 1, 1], 'hairC');
    if (L.hair === 'long') add('head', cap(0.07, 0.2), [0, -0.03, -0.085], null, [1.35, 1, 0.5], 'hairC');
    if (L.beard === 'short') add('head', new THREE.SphereGeometry(0.07, 16, 12), [0, 0.045, 0.07], null, [1.05, 0.9, 0.75], 'hairC');
    if (L.beard === 'bushy') add('head', new THREE.SphereGeometry(0.085, 16, 12), [0, 0.015, 0.075], null, [1.15, 1.4, 0.8], 'hairC');
    if (L.beard === 'long') add('head', new THREE.SphereGeometry(0.085, 16, 12), [0, -0.035, 0.08], null, [1.05, 1.95, 0.75], 'hairC');
    if (L.front) {
      add('chest', new THREE.BoxGeometry(0.1, 0.3, 0.012), [0, 0.27, 0.096], null, [1, 1, 1], 'top', { colourOnly: true, build: 1, zb: 0.096 });
      add('chest', new THREE.BoxGeometry(0.03, 0.27, 0.012), [0, 0.255, 0.103], null, [1, 1, 1], 'tie', { colourOnly: true, zb: 0.103 });
    }
    applyBuild(F);
  }
  function applyPose(F, j) { JOINTS.forEach(([k]) => { const r = j[k] || [0, 0, 0]; F.joints[k].rotation.set(r[0], r[1], r[2]); }); }
  function readPose(F) { const o = {}; JOINTS.forEach(([k]) => { const r = F.joints[k].rotation; if (r.x || r.y || r.z) o[k] = [r4(r.x), r4(r.y), r4(r.z)]; }); return o; }
  function relabel(F) { F.root.remove(F.label); F.label.material.map.dispose(); F.label = labelSprite(F.name || 'Person'); F.label.position.set(0, 2.0, 0); F.root.add(F.label); }
  function dropToFloor(obj) {
    obj.updateMatrixWorld(true); const bb = new THREE.Box3();
    obj.traverse(o => { if (o.isMesh) bb.expandByObject(o); });
    if (!bb.isEmpty()) obj.position.y -= bb.min.y;
  }
  function mirrorPose(F) {
    const p = readPose(F), out = {};
    Object.keys(p).forEach(k => {
      const r = p[k], m = /^(.*)([LR])$/.exec(k), nk = m ? m[1] + (m[2] === 'L' ? 'R' : 'L') : k;
      out[nk] = [r[0], -r[1], -r[2]];
    });
    applyPose(F, out);
  }

  /* ---------- props ---------- */
  function makeProp(o) {
    const def = PROPS[o.kind] || PROPS.box, P = { kind: 'prop', type: o.kind in PROPS ? o.kind : 'box', id: o.id || uid('p'), name: o.name || def[0], root: new THREE.Group(), meshes: [] };
    P.mat = new THREE.MeshStandardMaterial({ color: PROP_GREY, roughness: 0.9 });
    def[1].forEach(([geo, pos, rot, scl]) => {
      const m = new THREE.Mesh(geo, P.mat); m.position.fromArray(pos); if (rot) m.rotation.set(rot[0], rot[1], rot[2]); if (scl) m.scale.fromArray(scl);
      m.castShadow = true; m.receiveShadow = true; m.userData.pick = { prop: P }; P.root.add(m); P.meshes.push(m);
    });
    if (o.pos) P.root.position.fromArray(o.pos); if (o.rot) P.root.rotation.set(o.rot[0], o.rot[1], o.rot[2]); if (o.scl) P.root.scale.fromArray(o.scl);
    scene.add(P.root); props.push(P); return P;
  }
  function disposeObj(X) { scene.remove(X.root); X.root.traverse(o => { if (o.isMesh && o.geometry && X.kind === 'fig') o.geometry.dispose(); }); if (X.mat) X.mat.dispose(); if (X.label) X.label.material.map.dispose(); }

  /* ---------- state ---------- */
  function serialize() {
    return {
      v: 1,
      figures: figs.map(F => ({ id: F.id, name: F.name, charId: F.charId, h: r4(F.h), b: r4(F.b), pose: F.pose, look: F.look, pos: F.root.position.toArray().map(r4), rot: [F.root.rotation.x, F.root.rotation.y, F.root.rotation.z].map(r4), joints: readPose(F) })),
      props: props.map(P => ({ id: P.id, kind: P.type, name: P.name, pos: P.root.position.toArray().map(r4), rot: [P.root.rotation.x, P.root.rotation.y, P.root.rotation.z].map(r4), scl: P.root.scale.toArray().map(r4) })),
      shot: { pos: shotCam.position.toArray().map(r4), target: shotCtl.target.toArray().map(r4), lens, roll, aspect: aspectKey },
      work: { pos: workCam.position.toArray().map(r4), target: workCtl.target.toArray().map(r4) },
      light: { az: light.az, el: light.el }
    };
  }
  function defaultState() {
    return { v: 1, figures: [{ name: 'Person 1', pos: [0, 0, 0], joints: POSES[0][2], pose: 'Stand' }], props: [], shot: { pos: [0, 1.45, 4.6], target: [0, 1.05, 0], lens: 35, roll: 0, aspect: '2:3' }, work: { pos: [4.2, 3.1, 6.2], target: [0, 0.9, 0] }, light: { az: 40, el: 55 } };
  }
  function restore(s, keepSel) {
    const selId = keepSel && sel ? (sel.fig || sel.prop).id : null, selJoint = keepSel && sel ? sel.joint : null;
    select(null);
    figs.forEach(disposeObj); props.forEach(disposeObj); figs = []; props = [];
    (s.figures || []).forEach(makeFigure); (s.props || []).forEach(makeProp);
    if (s.shot) { shotCam.position.fromArray(s.shot.pos); shotCtl.target.fromArray(s.shot.target); lens = s.shot.lens || 35; roll = s.shot.roll || 0; aspectKey = s.shot.aspect || '2:3'; }
    if (s.work) { workCam.position.fromArray(s.work.pos); workCtl.target.fromArray(s.work.target); workCtl.update(); }
    if (s.light) light = { az: s.light.az, el: s.light.el };
    applyLens(); applyLight(); syncBar(); layout();
    if (selId) { const F = figs.find(f => f.id === selId), P = props.find(p => p.id === selId); if (F) select({ fig: F, joint: selJoint }); else if (P) select({ prop: P }); }
    renderInspector();
  }
  function pushUndo() { undoS.push(JSON.stringify(serialize())); if (undoS.length > 80) undoS.shift(); redoS.length = 0; syncUndo(); }
  function undo() { if (!undoS.length) return; redoS.push(JSON.stringify(serialize())); restore(JSON.parse(undoS.pop()), true); changed(); syncUndo(); }
  function redo() { if (!redoS.length) return; undoS.push(JSON.stringify(serialize())); restore(JSON.parse(redoS.pop()), true); changed(); syncUndo(); }
  function edit(fn) { pushUndo(); fn(); changed(); }

  /* ---------- saving ---------- */
  function say(t, err) { stat.textContent = t || ''; stat.classList.toggle('err', !!err); }
  function lkey() { return 'ml-set-' + pj + '-' + sceneName; }
  function changed() {
    dirty = true; lsSet(lkey(), { t: Date.now(), pending: true, data: serialize() });
    say('Unsaved'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 1500);
  }
  function camChanged() { if (!pj) return; lsSet(lkey(), { t: Date.now(), pending: true, data: serialize() }); dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(save, 2500); }
  function save() {
    clearTimeout(saveTimer); if (!dirty) return saving;
    if (!B.gHave()) { say('Kept on this device. Connect Google Drive to save it.'); return Promise.resolve(true); }
    dirty = false; const name = sceneName, p = pj, text = JSON.stringify(serialize(), null, 1); say('Saving…');
    saving = saving.then(() => B.folderPath([B.DRIVE_ROOT, p, 'set', name]).then(fid => sceneFile && sceneFile.__scene === name ? B.patchFile(sceneFile, text, 'application/json') : B.createFile(fid, 'scene.json', 'application/json', text).then(f => { f.__scene = name; if (name === sceneName) sceneFile = f; })))
      .then(() => { if (!dirty) { say('Saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); lsSet('ml-set-' + p + '-' + name, { t: Date.now(), pending: false, data: JSON.parse(text) }); } return true; })
      .catch(e => { dirty = true; say('Save failed (' + String(e && e.message || e).slice(0, 40) + '). Tap to retry.', true); return true; });
    return saving;
  }

  /* ---------- selection ---------- */
  function highlight(on) {
    if (!sel) return;
    const col = on ? SEL : 0x000000;
    if (sel.prop) { sel.prop.mat.emissive.setHex(col); sel.prop.mat.emissiveIntensity = on ? 0.35 : 0; return; }
    const F = sel.fig;
    if (!sel.joint) { F.mat.emissive.setHex(col); F.mat.emissiveIntensity = on ? 0.25 : 0; return; }
    F.mat.emissive.setHex(0); F.mat.emissiveIntensity = 0;
    F.meshes.forEach(m => { if (m.userData.pick.joint === sel.joint) { if (on) { if (!m.userData.selMat) { m.userData.selMat = F.mat.clone(); m.userData.selMat.emissive.setHex(SEL); m.userData.selMat.emissiveIntensity = 0.45; } m.material = m.userData.selMat; } else m.material = F.mat; } });
  }
  function select(s) {
    if (sel) { highlight(false); if (sel.fig) sel.fig.meshes.forEach(m => { m.material = sel.fig.mat; }); }
    sel = s; tc.detach();
    if (sel) {
      highlight(true);
      if (sel.prop) { tc.setMode(tmode); tc.setSpace('world'); tc.attach(sel.prop.root); }
      else if (sel.joint) { tc.setMode('rotate'); tc.setSpace('local'); tc.attach(sel.fig.joints[sel.joint]); }
      else { tc.setMode(tmode === 'scale' ? 'translate' : tmode); tc.setSpace('world'); tc.attach(sel.fig.root); }
      tc.showX = tc.showZ = !(sel.fig && !sel.joint && tc.mode === 'rotate');
    }
    tc.visible = !!sel; syncModeBtns(); renderInspector();
  }
  function setTmode(m) {
    tmode = m;
    if (sel && !(sel.fig && sel.joint)) { const mm = sel.fig && m === 'scale' ? 'translate' : m; tc.setMode(mm); tc.showX = tc.showZ = !(sel.fig && mm === 'rotate'); }
    syncModeBtns();
  }
  tc.addEventListener('dragging-changed', e => {
    (mode === 'work' ? workCtl : shotCtl).enabled = !e.value;
    if (e.value) pushUndo(); else { if (sel && sel.fig && sel.joint) sel.fig.pose = sel.fig.pose && !/ \(edited\)$/.test(sel.fig.pose) ? sel.fig.pose + ' (edited)' : sel.fig.pose; changed(); renderInspector(); }
  });

  // picking: a tap (not a drag) on a mesh selects it. First tap on a person selects the whole body, the next tap on them picks a joint.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: Date.now(), gizmo: tc.axis !== null }; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (!down) return; const d = down; down = null;
    if (d.gizmo || tc.dragging || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || Date.now() - d.t > 600) return;
    const r = renderer.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, mode === 'work' ? workCam : shotCam);
    const hit = ray.intersectObjects(figs.flatMap(F => F.meshes).concat(props.flatMap(P => P.meshes)), false)[0];
    if (!hit) { select(null); return; }
    const pk = hit.object.userData.pick;
    if (pk.prop) select({ prop: pk.prop });
    else if (sel && sel.fig === pk.fig) select({ fig: pk.fig, joint: pk.joint });
    else select({ fig: pk.fig, joint: null });
  });

  /* ---------- toolbar ---------- */
  const stat = mk('button', 'sstat'); stat.type = 'button'; stat.addEventListener('click', () => { if (dirty) save(); });
  const sceneSel = mk('select'); sceneSel.setAttribute('aria-label', 'Scene');
  const bNewScene = bt('+ Scene', 'btn', 'Start a new empty set'), bRename = bt('Rename', 'btn', 'Rename this set');
  const bPerson = bt('+ Person', 'btn', 'Add a mannequin');
  const propSel = mk('select'); propSel.setAttribute('aria-label', 'Add a prop');
  propSel.append(new Option('+ Prop…', ''), ...Object.keys(PROPS).map(k => new Option(PROPS[k][0], k)));
  const bMove = bt('Move', 'btn', 'Move (W)'), bRot = bt('Rotate', 'btn', 'Rotate (E)'), bScale = bt('Scale', 'btn', 'Scale props (R)');
  const bUndo = bt('↩', 'btn', 'Undo (Ctrl+Z)'), bRedo = bt('↪', 'btn', 'Redo (Ctrl+Y)');
  const bConn = bt('Connect Google Drive', 'btn');
  const sepA = () => mk('span', 'sep');
  bar1.append(sceneSel, bNewScene, bRename, sepA(), bPerson, propSel, sepA(), bMove, bRot, bScale, sepA(), bUndo, bRedo, stat, bConn);

  const bWork = bt('Work view', 'btn', 'Free view for building the set and posing'), bCam = bt('Camera', 'btn', 'Look through the shot camera; dragging moves the camera');
  const bHere = bt('Camera here', 'btn', 'Put the shot camera where the work view is');
  const aspSel = mk('select'); aspSel.setAttribute('aria-label', 'Frame shape'); ASPECTS.forEach(a => aspSel.append(new Option(a[1], a[0])));
  const lensR = mk('input'); lensR.type = 'range'; lensR.min = '14'; lensR.max = '135'; lensR.step = '1'; const lensV = mk('span', 'val');
  const rollR = mk('input'); rollR.type = 'range'; rollR.min = '-35'; rollR.max = '35'; rollR.step = '1'; const rollV = mk('span', 'val');
  const lensL = mk('label'); lensL.append('Lens', lensR, lensV); const rollL = mk('label'); rollL.append('Tilt', rollR, rollV);
  const bShot = bt('📷 Take shot', 'btn pri', 'Save what the camera sees');
  bShot.style.cssText = 'background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:600';
  bar2.append(bWork, bCam, bHere, sepA(), aspSel, lensL, rollL, sepA(), bShot);

  function syncBar() {
    aspSel.value = aspectKey; lensR.value = String(lens); lensV.textContent = lens + 'mm'; rollR.value = String(roll); rollV.textContent = roll + '°';
    bWork.classList.toggle('on', mode === 'work'); bCam.classList.toggle('on', mode === 'camera'); bHere.hidden = mode !== 'work';
    bConn.hidden = B.gHave();
  }
  function syncModeBtns() {
    const jointSel = sel && sel.fig && sel.joint;
    bMove.classList.toggle('on', !jointSel && tmode === 'translate'); bRot.classList.toggle('on', jointSel || tmode === 'rotate'); bScale.classList.toggle('on', !jointSel && tmode === 'scale');
    bMove.disabled = bScale.disabled = !!jointSel;
  }
  function syncUndo() { bUndo.disabled = !undoS.length; bRedo.disabled = !redoS.length; }
  bMove.onclick = () => setTmode('translate'); bRot.onclick = () => setTmode('rotate'); bScale.onclick = () => setTmode('scale');
  bUndo.onclick = undo; bRedo.onclick = redo;
  bPerson.onclick = () => edit(() => {
    const n = figs.length + 1, F = makeFigure({ name: 'Person ' + n, joints: POSES[0][2], pose: 'Stand', pos: [workCtl.target.x + (figs.length ? 0.8 : 0), 0, workCtl.target.z] });
    select({ fig: F, joint: null });
  });
  propSel.onchange = () => {
    const k = propSel.value; propSel.value = ''; if (!k) return;
    edit(() => { const P = makeProp({ kind: k, pos: [workCtl.target.x + 1.2, 0, workCtl.target.z] }); select({ prop: P }); });
  };
  bWork.onclick = () => setMode('work'); bCam.onclick = () => setMode('camera');
  bHere.onclick = () => edit(() => { shotCam.position.copy(workCam.position); shotCtl.target.copy(workCtl.target); syncShotCam(); });
  aspSel.onchange = () => edit(() => { aspectKey = aspSel.value; applyLens(); layout(); });
  lensR.oninput = () => { lens = +lensR.value; lensV.textContent = lens + 'mm'; applyLens(); };
  lensR.onpointerdown = () => pushUndo(); lensR.onchange = () => changed();
  rollR.oninput = () => { roll = +rollR.value; rollV.textContent = roll + '°'; };
  rollR.onpointerdown = () => pushUndo(); rollR.onchange = () => changed();
  bConn.onclick = () => { B.gConnect().then(() => { syncBar(); const p = pj; pj = null; open(p); }).catch(e => say('Google sign-in failed (' + String(e && e.message || e).slice(0, 40) + ')', true)); };
  workCtl.addEventListener('end', camChanged); shotCtl.addEventListener('end', camChanged);

  function setMode(m) {
    mode = m; workCtl.enabled = m === 'work'; shotCtl.enabled = m === 'camera';
    tc.camera = m === 'work' ? workCam : shotCam; camHelper.visible = m === 'work';
    syncBar(); layout();
  }

  /* ---------- scenes ---------- */
  function listScenes() {
    return B.folderPath([B.DRIVE_ROOT, pj, 'set']).then(B.listChildFolders).then(fs => fs.map(f => f.name));
  }
  function fillSceneSel() {
    sceneSel.textContent = '';
    const names = sceneList.slice(); if (sceneName && names.indexOf(sceneName) < 0) names.unshift(sceneName);
    names.forEach(n => sceneSel.append(new Option(n, n))); sceneSel.value = sceneName;
  }
  sceneSel.onchange = () => { const n = sceneSel.value; save().then(() => openScene(n)); };
  bNewScene.onclick = () => {
    const n = clean(prompt('Name for the new set (for example "Tea shop counter"):', ''));
    if (!n) return; if (sceneList.indexOf(n) >= 0) { alert('There is already a set called "' + n + '".'); return; }
    save().then(() => { sceneList.push(n); openScene(n, true); });
  };
  bRename.onclick = () => {
    const n = clean(prompt('New name for this set:', sceneName)); if (!n || n === sceneName) return;
    if (sceneList.indexOf(n) >= 0) { alert('There is already a set called "' + n + '".'); return; }
    if (!B.gHave()) { alert('Connect Google Drive first.'); return; }
    save().then(() => B.folderPath([B.DRIVE_ROOT, pj, 'set', sceneName])).then(fid => B.patchMeta(fid, { name: n }).then(() => {
      B.forgetFolder([B.DRIVE_ROOT, pj, 'set', sceneName]);
      const old = lsGet(lkey(), null); sceneList = sceneList.map(x => x === sceneName ? n : x); sceneName = n; if (old) lsSet(lkey(), old);
      if (sceneFile) sceneFile.__scene = n; lsSet('ml-set-last-' + pj, n); fillSceneSel(); say('Renamed');
    })).catch(e => say('Rename failed (' + String(e && e.message || e).slice(0, 40) + ')', true));
  };
  function openScene(name, fresh) {
    const tok = ++loadTok; sceneName = name; sceneFile = null; undoS.length = redoS.length = 0; syncUndo(); dirty = false;
    lsSet('ml-set-last-' + pj, name); fillSceneSel(); shots = []; renderShots();
    const local = lsGet(lkey(), null);
    if (fresh || !B.gHave()) { restore(local ? local.data : defaultState()); if (fresh) changed(); else if (local && local.pending) { dirty = true; say('Kept on this device. Connect Google Drive to save it.'); } else say(''); return Promise.resolve(); }
    say('Opening…');
    return B.folderPath([B.DRIVE_ROOT, pj, 'set', name]).then(B.listFiles).then(fs => {
      if (tok !== loadTok) return;
      const f = fs.find(x => x.name === 'scene.json');
      if (local && local.pending) { restore(local.data); if (f) { f.__scene = name; sceneFile = f; } changed(); return; }
      if (!f) { restore(local ? local.data : defaultState()); say(''); return; }
      f.__scene = name; sceneFile = f;
      return B.readDoc(f).then(tx => { if (tok !== loadTok) return; let s; try { s = JSON.parse(tx); } catch (e) { s = null; } restore(s || defaultState()); say(s ? '' : 'scene.json could not be read; started fresh', !s); });
    }).then(() => { if (tok === loadTok) loadShots(); }).catch(e => { if (tok !== loadTok) return; restore(local ? local.data : defaultState()); say('Could not open from Drive (' + String(e && e.message || e).slice(0, 40) + ')', true); });
  }
  function open(p) {
    if (p === pj) return; pj = p; sceneList = []; chars = []; syncBar();
    const last = lsGet('ml-set-last-' + p, null);
    if (!B.gHave()) { sceneList = last ? [last] : []; return openScene(last || 'Set 1'); }
    B.loadChars(p).then(cs => { chars = cs || []; renderInspector(); }).catch(() => {});
    return listScenes().then(ns => { if (pj !== p) return; sceneList = ns; return openScene(last && ns.indexOf(last) >= 0 ? last : ns[0] || 'Set 1', !ns.length); })
      .catch(e => { say('Could not reach Drive (' + String(e && e.message || e).slice(0, 40) + ')', true); openScene(last || 'Set 1'); });
  }

  /* ---------- inspector ---------- */
  function row(label, ...els) { const r = mk('div', 'row'); if (label) r.append(mk('label', null, label)); r.append(...els); return r; }
  function slider(min, max, step, val, fmt, onInput) {
    const i = mk('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = val; const v = mk('span', 'val', fmt(val));
    i.onpointerdown = () => pushUndo(); i.oninput = () => { v.textContent = fmt(+i.value); onInput(+i.value); }; i.onchange = () => changed();
    return [i, v];
  }
  function twoTap(b, label, fn) {
    b.onclick = () => { if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Tap again'; setTimeout(() => { b.classList.remove('armed'); b.textContent = label; }, 3000); return; } fn(); };
  }
  function renderInspector() {
    ins.textContent = '';
    if (!sel) {
      ins.append(mk('h3', null, sceneName || 'Set'));
      ins.append(mk('p', null, mode === 'work' ? 'Click a person or prop to select it. Click a selected person again on an arm, leg, head… to bend that joint. Drag empty space to look around, right-drag to slide, wheel to zoom.' : 'You are looking through the shot camera. Drag to orbit it, right-drag to slide, wheel to move closer. The lines split the frame in thirds.'));
      if (figs.length) { ins.append(mk('h4', null, 'People')); const l = mk('div', 'list'); figs.forEach(F => { const b = bt(F.name + (F.charId ? ' · ' + F.charId : '')); b.onclick = () => select({ fig: F, joint: null }); l.append(b); }); ins.append(l); }
      if (props.length) { ins.append(mk('h4', null, 'Props')); const l = mk('div', 'list'); props.forEach(P => { const b = bt(P.name); b.onclick = () => select({ prop: P }); l.append(b); }); ins.append(l); }
      ins.append(mk('h4', null, 'Light'));
      ins.append(row('Around', ...slider(0, 360, 1, light.az, v => v + '°', v => { light.az = v; applyLight(); })));
      ins.append(row('Height', ...slider(5, 90, 1, light.el, v => v + '°', v => { light.el = v; applyLight(); })));
      return;
    }
    if (sel.prop) {
      const P = sel.prop; ins.append(mk('h3', null, P.name));
      const nm = mk('input'); nm.type = 'text'; nm.value = P.name; nm.onchange = () => edit(() => { P.name = nm.value.trim() || PROPS[P.type][0]; });
      ins.append(row('Name', nm));
      const g = mk('div', 'grid');
      const bDrop = bt('On floor'), bRs = bt('Reset size'), bDup = bt('Duplicate'), bDel = bt('Delete', 'btn danger'), bDone = bt('Done');
      bDrop.onclick = () => edit(() => dropToFloor(P.root)); bRs.onclick = () => edit(() => P.root.scale.set(1, 1, 1));
      bDup.onclick = () => edit(() => { const s = serialize().props.find(x => x.id === P.id); s.id = null; s.pos[0] += 0.6; s.name = P.name; select({ prop: makeProp(s) }); });
      twoTap(bDel, 'Delete', () => edit(() => { const p = P; select(null); disposeObj(p); props = props.filter(x => x !== p); renderInspector(); }));
      bDone.onclick = () => select(null);
      g.append(bDrop, bRs, bDup, bDel, bDone); ins.append(g);
      ins.append(mk('p', null, 'Use Move, Rotate and Scale in the top bar. Hold Shift while dragging to snap.'));
      return;
    }
    const F = sel.fig;
    ins.append(mk('h3', null, F.name + (sel.joint ? ' · ' + JLABEL[sel.joint] : '')));
    if (sel.joint) {
      const g = mk('div', 'grid'), bWhole = bt('Whole body'), bReset = bt('Reset joint');
      bWhole.onclick = () => select({ fig: F, joint: null });
      bReset.onclick = () => edit(() => F.joints[sel.joint].rotation.set(0, 0, 0));
      g.append(bWhole, bReset); ins.append(g);
      ins.append(mk('p', null, 'Drag the rings to bend. Red, green and blue each turn one way. Click another body part to switch joint.'));
    }
    const js = mk('select'); js.append(new Option('Pick a joint…', ''), ...JOINTS.map(j => new Option(j[3], j[0]))); js.value = sel.joint || '';
    js.onchange = () => select({ fig: F, joint: js.value || null }); ins.append(row('Joint', js));
    const nm = mk('input'); nm.type = 'text'; nm.value = F.name; nm.onchange = () => edit(() => { F.name = nm.value.trim() || 'Person'; relabel(F); });
    ins.append(row('Name', nm));
    const cs = mk('select'); cs.append(new Option(chars.length ? '— no character —' : (B.gHave() ? '— no characters.md —' : '— connect Drive —'), ''));
    const groups = {}; chars.forEach(c => (groups[c.group || 'Characters'] = groups[c.group || 'Characters'] || []).push(c));
    Object.keys(groups).forEach(gn => { const og = mk('optgroup'); og.label = gn; groups[gn].forEach(c => og.append(new Option(c.name, c.id))); cs.append(og); });
    if (F.charId && !chars.some(c => c.id === F.charId)) cs.append(new Option(F.charId, F.charId));
    cs.value = F.charId;
    cs.onchange = () => edit(() => { F.charId = cs.value; const c = chars.find(x => x.id === cs.value); if (c && /^Person( \d+)?$/.test(F.name)) { F.name = c.name; relabel(F); } renderInspector(); });
    ins.append(row('Is', cs));
    ins.append(row('Height', ...slider(0.5, 2.4, 0.01, F.h, v => v.toFixed(2) + ' m', v => { F.h = v; applyBuild(F); })));
    ins.append(row('Build', ...slider(0.7, 1.8, 0.01, F.b, v => (v < 0.9 ? 'slim ' : v > 1.45 ? 'very muscular ' : v > 1.15 ? 'broad ' : '') + v.toFixed(2), v => { F.b = v; applyBuild(F); })));
    ins.append(mk('h4', null, 'Look'));
    const lookSel = (opts, key) => { const s = mk('select'); opts.forEach(([v, t]) => s.append(new Option(t, v))); s.value = F.look[key]; s.onchange = () => edit(() => { F.look[key] = s.value; buildLook(F); }); return s; };
    ins.append(row('Hair', lookSel(HAIRS, 'hair')), row('Beard', lookSel(BEARDS, 'beard')));
    const fr = mk('input'); fr.type = 'checkbox'; fr.checked = !!F.look.front; fr.onchange = () => edit(() => { F.look.front = fr.checked; buildLook(F); });
    const frl = mk('label'); frl.append(fr, ' Shirt front + tie (under a vest or jacket)'); ins.append(frl);
    const cg = mk('div', 'cols');
    LOOK_COLS.forEach(([key, label]) => { const c = mk('input'); c.type = 'color'; c.value = F.look[key]; c.title = label; c.onchange = () => edit(() => { F.look[key] = c.value; }); const l = mk('label'); l.append(c, label); cg.append(l); });
    ins.append(cg, mk('p', null, 'Colours only go into colour.png when you take a shot; the set stays grey.'));
    ins.append(mk('h4', null, 'Pose' + (F.pose ? ' · ' + F.pose : '')));
    const pg = mk('div', 'grid');
    POSES.forEach(([k, label, j, rot]) => {
      const b = bt(label); b.onclick = () => edit(() => {
        applyPose(F, j); const ry = F.root.rotation.y; F.root.rotation.set(rot ? rot[0] : 0, ry, rot ? rot[2] : 0);
        dropToFloor(F.root); F.pose = label; renderInspector();
      });
      pg.append(b);
    });
    ins.append(pg);
    ins.append(mk('h4', null, 'Body'));
    const g2 = mk('div', 'grid');
    const bMir = bt('Mirror pose'), bFl = bt('On floor'), bUp = bt('Stand up'), bDup = bt('Duplicate'), bDel = bt('Delete', 'btn danger'), bDone = bt('Done');
    bMir.onclick = () => edit(() => { mirrorPose(F); F.pose = F.pose ? F.pose.replace(/ \(mirrored\)$/, '') + ' (mirrored)' : ''; renderInspector(); });
    bFl.onclick = () => edit(() => dropToFloor(F.root));
    bUp.title = 'Undo any tipping over: stand upright, keep the facing direction';
    bUp.onclick = () => edit(() => { F.root.rotation.x = 0; F.root.rotation.z = 0; dropToFloor(F.root); });
    bDup.onclick = () => edit(() => { const s = serialize().figures.find(x => x.id === F.id); s.id = null; s.pos[0] += 0.8; s.name = F.name + ' copy'; select({ fig: makeFigure(s), joint: null }); });
    twoTap(bDel, 'Delete', () => edit(() => { const f = F; select(null); disposeObj(f); figs = figs.filter(x => x !== f); renderInspector(); }));
    bDone.onclick = () => select(null);
    g2.append(bMir, bFl, bUp, bDup, bDel, bDone); ins.append(g2);
  }

  /* ---------- keyboard ---------- */
  window.addEventListener('keydown', e => {
    if (root.hidden || root.offsetParent === null) return;
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (document.querySelector('.setx')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'w') setTmode('translate'); else if (k === 'e') setTmode('rotate'); else if (k === 'r') setTmode('scale');
    else if (k === 'escape') select(null);
    else if (k === 'c') setMode(mode === 'work' ? 'camera' : 'work');
    else if ((k === 'delete' || k === 'backspace') && sel && !sel.joint) {
      e.preventDefault();
      edit(() => { const s = sel; select(null); if (s.prop) { disposeObj(s.prop); props = props.filter(x => x !== s.prop); } else { disposeObj(s.fig); figs = figs.filter(x => x !== s.fig); } renderInspector(); });
    }
    else if (k === 'shift') { tc.setTranslationSnap(0.1); tc.setRotationSnap(15 * DEG); tc.setScaleSnap(0.1); }
  });
  window.addEventListener('keyup', e => { if (e.key === 'Shift') { tc.setTranslationSnap(null); tc.setRotationSnap(null); tc.setScaleSnap(null); } });

  /* ---------- layout + loop ---------- */
  function layout() {
    const w = vp.clientWidth, h = vp.clientHeight; if (!w || !h) return;
    if (mode === 'work') {
      renderer.setSize(w, h); workCam.aspect = w / h; workCam.updateProjectionMatrix(); thirds.hidden = true;
      vptag.textContent = 'Work view';
    } else {
      const a = aspect(), m = 12; let fw = w - 2 * m, fh = fw / a; if (fh > h - 2 * m) { fh = h - 2 * m; fw = fh * a; }
      fw = Math.max(40, Math.floor(fw)); fh = Math.max(40, Math.floor(fh)); renderer.setSize(fw, fh);
      thirds.hidden = false; thirds.style.width = fw + 'px'; thirds.style.height = fh + 'px';
      vptag.textContent = 'Camera · ' + (ASPECTS.find(x => x[0] === aspectKey) || ASPECTS[0])[1] + ' · ' + lens + 'mm';
    }
    applyLens();
  }
  new ResizeObserver(layout).observe(vp);
  let running = false;
  function loop() {
    if (root.hidden || root.offsetParent === null) { running = false; return; }
    syncShotCam(); if (mode === 'work') workCtl.update();
    if (mode === 'camera') vptag.textContent = 'Camera · ' + (ASPECTS.find(x => x[0] === aspectKey) || ASPECTS[0])[1] + ' · ' + lens + 'mm' + (roll ? ' · tilt ' + roll + '°' : '');
    renderer.render(scene, mode === 'work' ? workCam : shotCam);
    requestAnimationFrame(loop);
  }

  /* ---------- the shot ---------- */
  let shotR = null;
  function shotSize() { const a = aspect(); let w, h; if (a >= 1) { w = SHOT_LONG; h = Math.round(SHOT_LONG / a); } else { h = SHOT_LONG; w = Math.round(SHOT_LONG * a); } return [w - w % 8, h - h % 8]; }
  const toBlob = c => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('picture failed')), 'image/png'));
  const depthMat = new THREE.ShaderMaterial({
    uniforms: { near: { value: 1 }, far: { value: 10 } },
    vertexShader: 'varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    // inverse depth (like MiDaS / Depth Anything): white = near, gentle falloff, floor included, empty space black
    fragmentShader: 'uniform float near; uniform float far; varying float vD; void main(){ float d = clamp((1.0 / max(vD, 0.001) - 1.0 / far) / (1.0 / near - 1.0 / far), 0.0, 1.0); gl_FragColor = vec4(vec3(pow(d, 0.8)), 1.0); }'
  });
  function worldPts(F) {
    F.root.updateMatrixWorld(true); const p = {}, v = new THREE.Vector3();
    ['armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'legR', 'shinR', 'footR', 'legL', 'shinL', 'footL'].forEach(k => { p[k] = F.joints[k].getWorldPosition(v.clone()); });
    p.neck = F.joints.neck.getWorldPosition(v.clone());
    Object.keys(FACE).forEach(k => { p[k] = F.marks[k].getWorldPosition(v.clone()); });
    p.top = F.joints.head.localToWorld(new THREE.Vector3(0, 0.23, 0));
    return p;
  }
  function project(w3, w, h) {
    const c = w3.clone().applyMatrix4(shotCam.matrixWorldInverse); if (c.z > -0.01) return null;
    const n = w3.clone().project(shotCam); return { x: (n.x + 1) / 2 * w, y: (1 - n.y) / 2 * h, inside: Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1 };
  }
  function describe(F, w, h) {
    const P = worldPts(F), camPos = shotCam.position, q = new THREE.Quaternion();
    const chestPos = F.joints.chest.getWorldPosition(new THREE.Vector3());
    const toCam = camPos.clone().sub(chestPos); toCam.y = 0; toCam.normalize();
    F.joints.chest.getWorldQuaternion(q); const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q); fwd.y = 0; fwd.normalize();
    const leftV = new THREE.Vector3(1, 0, 0).applyQuaternion(q); leftV.y = 0; leftV.normalize();
    const ang = Math.acos(Math.max(-1, Math.min(1, fwd.dot(toCam)))) / DEG, side = leftV.dot(toCam) > 0 ? 'their left side toward the camera' : 'their right side toward the camera';
    const facing = ang < 25 ? 'facing the camera' : ang < 65 ? 'three-quarter view, ' + side : ang < 115 ? 'profile, ' + side : ang < 155 ? 'three-quarter from behind, ' + side : 'back to the camera';
    F.joints.head.getWorldQuaternion(q); const hf = new THREE.Vector3(0, 0, 1).applyQuaternion(q), toCamH = camPos.clone().sub(P.nose).normalize();
    const look = hf.dot(toCamH) > 0.93 ? 'looking into the camera' : hf.y < -0.45 ? 'looking down' : hf.y > 0.45 ? 'looking up' : '';
    const pts = {}; Object.keys(P).forEach(k => { pts[k] = project(P[k], w, h); });
    const ins = k => pts[k] && pts[k].inside;
    const vis = Object.values(pts).filter(Boolean);
    if (!vis.some(p => p.inside)) return { inFrame: false, pts, facing };
    const xs = vis.map(p => p.x), ys = vis.map(p => p.y);
    const bb = { x: Math.round(Math.max(0, Math.min(...xs))), y: Math.round(Math.max(0, Math.min(...ys))), x2: Math.round(Math.min(w, Math.max(...xs))), y2: Math.round(Math.min(h, Math.max(...ys))) };
    const framing = (ins('footL') || ins('footR')) && ins('top') ? 'full body' : (ins('shinL') || ins('shinR')) ? 'knees up' : (ins('legL') || ins('legR')) ? 'waist up' : (ins('armL') || ins('armR')) ? 'chest up' : ins('nose') || ins('top') ? 'close-up on the face' : 'partly in frame';
    const cx = (bb.x + bb.x2) / 2 / w, where = cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : 'center';
    const tall = (bb.y2 - bb.y) / h, size = tall < 0.18 ? 'small in the distance' : tall < 0.45 ? 'mid-distance' : 'close';
    return { inFrame: true, pts, facing, look, framing, where, size, box: [bb.x, bb.y, bb.x2 - bb.x, bb.y2 - bb.y] };
  }
  function cameraWords() {
    const dir = new THREE.Vector3(); shotCam.getWorldDirection(dir); const pitch = Math.asin(Math.max(-1, Math.min(1, dir.y))) / DEG;
    const angle = pitch < -55 ? "bird's-eye view, looking straight down" : pitch < -15 ? 'high angle, looking down' : pitch <= 15 ? 'eye level' : pitch <= 55 ? 'low angle, looking up' : "worm's-eye view, looking straight up";
    const lw = lens < 24 ? 'ultra-wide lens, strong perspective' : lens < 35 ? 'wide lens' : lens < 60 ? 'normal lens' : lens < 100 ? 'portrait telephoto lens, flattened perspective' : 'long telephoto lens, very flat perspective';
    return { angle, lens: lw, pitch: Math.round(pitch), dutch: roll ? 'dutch angle, tilted ' + Math.abs(roll) + '° ' + (roll > 0 ? 'clockwise' : 'counter-clockwise') : '' };
  }
  function drawPose(descs, w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h); const sw = Math.max(3, 4 * Math.min(w, h) / 512), rr = Math.max(3, 4 * Math.min(w, h) / 512);
    descs.forEach(({ F, d }) => {
      if (!d.inFrame) return;
      const P = worldPts(F), camPos = shotCam.position, q = new THREE.Quaternion(); F.joints.head.getWorldQuaternion(q);
      const hf = new THREE.Vector3(0, 0, 1).applyQuaternion(q), hl = new THREE.Vector3(1, 0, 0).applyQuaternion(q), toCam = camPos.clone().sub(P.nose).normalize();
      const front = hf.dot(toCam) > -0.15, sideL = hl.dot(toCam);
      const show = { nose: front, eyeL: front && sideL > -0.55, eyeR: front && sideL < 0.55, earL: sideL > -0.35, earR: sideL < 0.35 };
      const kp = OP_KEYS.map(k => { const p = d.pts[k]; return p && (show[k] !== false) ? p : null; });
      OP_LIMBS.forEach(([a, b], i) => {
        const A = kp[a], Bp = kp[b]; if (!A || !Bp) return;
        const mx = (A.x + Bp.x) / 2, my = (A.y + Bp.y) / 2, len = Math.hypot(A.x - Bp.x, A.y - Bp.y) / 2, an = Math.atan2(Bp.y - A.y, Bp.x - A.x);
        x.save(); x.globalAlpha = 0.6; x.fillStyle = 'rgb(' + OP_COL[i].join(',') + ')'; x.beginPath(); x.ellipse(mx, my, Math.max(len, 1), sw, an, 0, Math.PI * 2); x.fill(); x.restore();
      });
      kp.forEach((p, i) => { if (!p) return; x.fillStyle = 'rgb(' + OP_COL[i].join(',') + ')'; x.beginPath(); x.arc(p.x, p.y, rr, 0, Math.PI * 2); x.fill(); });
    });
    return c;
  }
  async function renderShot() {
    const [w, h] = shotSize();
    if (!shotR) { shotR = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); shotR.shadowMap.enabled = true; shotR.shadowMap.type = THREE.PCFSoftShadowMap; shotR.setPixelRatio(1); }
    shotR.setSize(w, h, false);
    const keepSel = sel; select(null);
    const hidden = [grid, camHelper, tc, ...figs.map(F => F.label)], was = hidden.map(o => o.visible); hidden.forEach(o => { o.visible = false; });
    const keepAspect = shotCam.aspect; shotCam.aspect = w / h; shotCam.updateProjectionMatrix(); syncShotCam();
    try {
      scene.background = new THREE.Color(SKY); shotR.render(scene, shotCam); const grey = await toBlob(shotR.domElement);
      // colour: the same shot with each person's Look colours (flat materials), wood floor, warm wall
      const cmats = [];
      const cm = hex => { const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.9 }); cmats.push(m); return m; };
      figs.forEach(F => { const L = F.look, pm = { skin: cm(L.skin), hairC: cm(L.hairC), top: cm(L.top), torso: cm(L.torso), legs: cm(L.legs), shoes: cm(L.shoes), tie: cm(COL_TIE) };
        F.meshes.forEach(m => { m.material = pm[m.userData.part] || pm.torso; if (m.userData.colourOnly) m.visible = true; }); });
      const propM = cm(COL_PROP); props.forEach(P => P.meshes.forEach(m => { m.material = propM; }));
      const floorMat = floor.material; floor.material = cm(COL_FLOOR); scene.background = new THREE.Color(COL_WALL);
      shotR.render(scene, shotCam); const colour = await toBlob(shotR.domElement);
      figs.forEach(F => F.meshes.forEach(m => { m.material = F.mat; if (m.userData.colourOnly) m.visible = false; })); props.forEach(P => P.meshes.forEach(m => { m.material = P.mat; }));
      floor.material = floorMat; cmats.forEach(m => m.dispose());
      // depth: inverse depth; near = a bit in front of the nearest person/prop, far = way back (floor fades out)
      let near = Infinity; const v = new THREE.Vector3();
      figs.concat(props).forEach(X => { const bb = new THREE.Box3().setFromObject(X.root); if (bb.isEmpty()) return; for (let i = 0; i < 8; i++) { v.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(shotCam.matrixWorldInverse); const z = -v.z; if (z > 0.05) near = Math.min(near, z); } });
      if (!isFinite(near)) near = 1.5;
      near = Math.max(0.05, near * 0.6); const far = Math.max(near * 30, 60);
      depthMat.uniforms.near.value = near; depthMat.uniforms.far.value = far;
      scene.overrideMaterial = depthMat; scene.background = new THREE.Color(0x000000); shotR.shadowMap.enabled = false;
      shotR.render(scene, shotCam); const depth = await toBlob(shotR.domElement);
      scene.overrideMaterial = null; scene.background = new THREE.Color(SKY); shotR.shadowMap.enabled = true;
      const descs = figs.map(F => ({ F, d: describe(F, w, h) }));
      const pose = await toBlob(drawPose(descs, w, h));
      return { w, h, grey, colour, depth, pose, descs };
    } finally {
      scene.overrideMaterial = null; scene.background = new THREE.Color(SKY);
      hidden.forEach((o, i) => { o.visible = was[i]; }); camHelper.visible = mode === 'work';
      shotCam.aspect = keepAspect; applyLens(); if (keepSel) select(keepSel);
    }
  }
  function shotJson(meta, r) {
    const cw = cameraWords(), A = ASPECTS.find(x => x[0] === aspectKey) || ASPECTS[0];
    const people = r.descs.map(({ F, d }) => ({ name: F.name, character: F.charId || null, look: F.look, build: r4(F.b), inFrame: d.inFrame, pose: F.pose || null, facing: d.facing, look: d.look || null, framing: d.framing || null, where: d.where || null, size: d.size || null, box: d.box || null, height_m: r4(F.h) }));
    const inF = people.filter(p => p.inFrame);
    const words = ['Camera: ' + cw.angle + ', ' + cw.lens + (cw.dutch ? ', ' + cw.dutch : '') + ', ' + A[1] + ' frame.']
      .concat(inF.map(p => p.name + (p.character ? ' [' + p.character + ']' : '') + ': ' + [p.where, p.framing, p.size, p.facing, p.look, p.pose ? 'pose ' + p.pose : ''].filter(Boolean).join(', ') + '.'))
      .concat(props.length ? ['Props on the set: ' + props.map(P => P.name).join(', ') + '.'] : []);
    return {
      v: 1, name: meta.name, panel: meta.panel || '', notes: meta.notes || '', scene: sceneName, project: pj, taken: new Date().toISOString(),
      size: [r.w, r.h], aspect: aspectKey, camera: { position: shotCam.position.toArray().map(r4), target: shotCtl.target.toArray().map(r4), lens_mm: lens, tilt_deg: roll, angle: cw.angle, pitch_deg: cw.pitch },
      people, summary: words.join('\n'),
      files: { shot: 'shot.png', colour: 'colour.png', depth: 'depth.png (inverse depth, floor included)', pose: 'pose.png', render: 'render.png (Claude writes this)' },
      set: serialize()
    };
  }
  function overlay(cls) { const o = mk('div', 'setx'), b = mk('div', 'box' + (cls ? ' ' + cls : '')); o.append(b); document.body.append(o); o.addEventListener('pointerdown', e => { if (e.target === o) o.remove(); }); return [o, b]; }
  bShot.onclick = () => {
    if (!B.gHave()) { say('Connect Google Drive to save shots.', true); return; }
    const n = (shots.reduce((m, s) => Math.max(m, parseInt(s.name, 10) || 0), 0)) + 1;
    const [o, b] = overlay(); b.append(mk('h3', null, 'Take shot'));
    const nm = mk('input'); nm.value = 'Shot ' + pad2(n); const lb1 = mk('label'); lb1.append('Name', nm);
    const pn = mk('input'); pn.placeholder = 'e.g. Chapter 1 · P3-2'; const lb2 = mk('label'); lb2.append('For panel (optional)', pn);
    const nt = mk('textarea'); nt.placeholder = 'What is happening: expressions, outfits, mood, time of day, anything the drawing needs that grey mannequins cannot show.'; const lb3 = mk('label'); lb3.append('Notes for the drawing', nt);
    const acts = mk('div', 'acts'), bC = bt('Cancel'), bS = bt('Save shot', 'btn'); bS.style.cssText = bShot.style.cssText; acts.append(bC, bS);
    b.append(lb1, lb2, lb3, acts); nm.focus(); nm.select();
    bC.onclick = () => o.remove();
    bS.onclick = () => {
      bS.disabled = true; bS.textContent = 'Saving…';
      const meta = { name: clean(nm.value) || 'Shot ' + pad2(n), panel: pn.value.trim(), notes: nt.value.trim() }, folder = pad2(n) + ' ' + meta.name.replace(/^Shot \d+$/, '').trim();
      const fname = folder.trim() || pad2(n);
      renderShot().then(r => {
        const js = JSON.stringify(shotJson(meta, r), null, 1);
        return save().then(() => B.folderPath([B.DRIVE_ROOT, pj, 'set', sceneName, 'shots', fname])).then(fid => Promise.all([
          B.createFile(fid, 'shot.png', 'image/png', r.grey), B.createFile(fid, 'colour.png', 'image/png', r.colour), B.createFile(fid, 'depth.png', 'image/png', r.depth), B.createFile(fid, 'pose.png', 'image/png', r.pose), B.createFile(fid, 'shot.json', 'application/json', js)
        ]));
      }).then(() => { o.remove(); say('Shot saved: ' + fname); loadShots(); })
        .catch(e => { bS.disabled = false; bS.textContent = 'Save shot'; say('Shot failed (' + String(e && e.message || e).slice(0, 50) + ')', true); });
    };
  };

  /* ---------- shots strip + viewer ---------- */
  const urlCache = {};
  function fileUrl(f) { if (urlCache[f.id]) return Promise.resolve(urlCache[f.id]); return B.gfetch(B.API + 'files/' + f.id + '?alt=media').then(r => r.blob()).then(b => (urlCache[f.id] = URL.createObjectURL(b))); }
  function loadShots() {
    if (!B.gHave()) return; const tok = loadTok, name = sceneName;
    B.folderPath([B.DRIVE_ROOT, pj, 'set', name, 'shots']).then(B.listChildFolders).then(fs => Promise.all(fs.map(f => B.listFiles(f.id).then(files => ({ name: f.name, id: f.id, files })))))
      .then(list => { if (tok !== loadTok) return; shots = list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); renderShots(); })
      .catch(() => {});
  }
  function renders(s) { return s.files.filter(f => /^render.*\.(png|jpe?g|webp)$/i.test(f.name)).sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || '')); }
  function renderShots() {
    shotsEl.textContent = '';
    shots.forEach(s => {
      const card = mk('button', 'shot'); card.type = 'button'; const im = mk('span', 'im'), rs = renders(s);
      card.append(im, mk('b', null, s.name), mk('i', rs.length ? 'done' : '', rs.length ? '✓ drawn' + (rs.length > 1 ? ' ×' + rs.length : '') : 'waiting for Claude'));
      const f = rs[0] || s.files.find(x => x.name === 'shot.png'); if (f) fileUrl(f).then(u => { im.style.backgroundImage = 'url("' + u + '")'; }).catch(() => {});
      card.onclick = () => viewShot(s); shotsEl.append(card);
    });
  }
  function viewShot(s) {
    const [o, b] = overlay('wide'); b.append(mk('h3', null, s.name));
    const tabs = mk('div', 'tabs2'), pic = mk('div', 'pic'), img = mk('img'), info = mk('pre'); pic.append(img);
    const rs = renders(s), views = rs.map((f, i) => [rs.length > 1 ? 'Drawn ' + (i + 1) : 'Drawn', f]).concat([['Shot', 'shot.png'], ['Depth', 'depth.png'], ['Pose', 'pose.png']].map(([l, n]) => [l, s.files.find(f => f.name === n)]).filter(x => x[1]));
    function show(i) { [...tabs.children].forEach((c, j) => c.classList.toggle('on', i === j)); img.removeAttribute('src'); fileUrl(views[i][1]).then(u => { img.src = u; }).catch(() => {}); }
    views.forEach((v, i) => { const t = bt(v[0]); t.onclick = () => show(i); tabs.append(t); });
    b.append(tabs, pic, info); if (views.length) show(0);
    let js = null; const jf = s.files.find(f => f.name === 'shot.json');
    if (jf) B.readDoc(jf).then(tx => { js = JSON.parse(tx); info.textContent = (js.panel ? 'Panel: ' + js.panel + '\n' : '') + (js.notes ? 'Notes: ' + js.notes + '\n\n' : '\n') + js.summary; }).catch(() => { info.textContent = 'Could not read shot.json'; });
    const acts = mk('div', 'acts'), bCam2 = bt('Use this camera'), bSet = bt('Bring back this set'), bDel = bt('Delete shot', 'btn danger'), bX = bt('Close');
    bCam2.title = 'Put the camera, lens and frame back the way they were for this shot'; bSet.title = 'Put every person, prop and the camera back the way they were for this shot';
    bCam2.onclick = () => { if (!js) return; edit(() => { shotCam.position.fromArray(js.camera.position); shotCtl.target.fromArray(js.camera.target); lens = js.camera.lens_mm; roll = js.camera.tilt_deg || 0; aspectKey = js.aspect; applyLens(); syncBar(); layout(); }); o.remove(); setMode('camera'); };
    bSet.onclick = () => { if (!js || !js.set) return; pushUndo(); restore(js.set); changed(); o.remove(); setMode('camera'); say('Set restored from ' + s.name + ' (Undo to go back)'); };
    twoTap(bDel, 'Delete shot', () => { B.trashFile(s.id).then(() => { o.remove(); B.forgetFolder([B.DRIVE_ROOT, pj, 'set', sceneName, 'shots', s.name]); loadShots(); say('Shot moved to Drive trash'); }).catch(e => say('Delete failed (' + String(e && e.message || e).slice(0, 40) + ')', true)); });
    bX.onclick = () => o.remove(); acts.append(bDel, bSet, bCam2, bX); b.append(acts);
  }

  applyLight(); setMode('work'); syncUndo(); syncModeBtns();
  return {
    show() {
      const p = B.proj(); syncBar();
      if (p !== pj) open(p);
      layout(); if (!running) { running = true; requestAnimationFrame(loop); }
      if (B.gHave() && pj && sceneName && !shots.length) loadShots();
    },
    flush() { return save().then(() => true); }
  };
}
