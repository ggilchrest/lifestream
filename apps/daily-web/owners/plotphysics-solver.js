/*
 * PlotPhysics web solver by NexRush, adapted from the PB module and
 * browser demo's default PlotPhysics preset (best, 534.21|none).
 * https://github.com/NexRushVr/plotphysics/blob/0948178b16b4d61dc2e09fc5e6586bbfaa299b91/docs/index.html
 * Retained Bone, Combined, their helpers and the default readout.
 * No website, reference animations, character assets or network loader.
 *
 * MIT License
 *
 * Copyright (c) 2026 NexRush
 * Copyright (c) 2026 るー (@ru__ru__ru__ru)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]], len = a => Math.hypot(a[0], a[1], a[2])
const unit = a => { const l = Math.max(len(a), 1e-12); return [a[0] / l, a[1] / l, a[2] / l] }, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1]), a[2] + k * (b[2] - a[2])]
const out = (r, v) => [r[0] * v[0] + r[1] * v[1] + r[2] * v[2], r[3] * v[0] + r[4] * v[1] + r[5] * v[2], r[6] * v[0] + r[7] * v[1] + r[8] * v[2]]
const into = (r, v) => [r[0] * v[0] + r[3] * v[1] + r[6] * v[2], r[1] * v[0] + r[4] * v[1] + r[7] * v[2], r[2] * v[0] + r[5] * v[1] + r[8] * v[2]]
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1], DOWN = [0, -1, 0], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
function arc(a, b, v) { const c = cross(a, b), x = cross(c, v), y = cross(c, x), k = 1 / (1 + dot(a, b)); return [v[0] + x[0] + k * y[0], v[1] + x[1] + k * y[1], v[2] + x[2] + k * y[2]] }
function square(r) { let x = unit(r.slice(0, 3)), y = r.slice(3, 6); y = unit(add(y, x, -dot(x, y))); return [...x, ...y, ...cross(x, y)] }
const mirrorP = p => [-p[0], p[1], p[2]], mirrorR = r => [r[0], -r[1], -r[2], -r[3], r[4], r[5], -r[6], r[7], r[8]]
class Bone {
  constructor(rig, side = 1) {
    const o = this.o = { pull: .2, spring: .2, gravity: 0, gravityFalloff: 0, stiffness: 0, immobile: 0, stretchMotion: 0, maxStretch: 0, maxSquish: 0, integrationType: 'Advanced', limitType: 'None', maxAngleX: 45, limitRotation: [0, 0, 0], ...rig }
    if (!['None', 'Angle'].includes(o.limitType)) throw Error('limit not ported: ' + o.limitType)
    this.side = side; this.root = rig.root; const d = add(rig.leaf, rig.root, -1); this.L = len(d); this.rest = unit(d); this.tip = rig.tip || rig.leaf; for (const k of ['pull', 'spring', 'stiffness']) o[k] = clamp(o[k], 0, 1)
    const [a, b, c] = o.limitRotation.map(x => x * Math.PI / 180), y = [-Math.sin(c) * Math.cos(a), Math.cos(c) * Math.cos(a), Math.sin(a)], bu = mirrorP(this.rest); this.axis = mirrorP(arc([0, 1, 0], bu, b ? [Math.cos(c) * Math.sin(b) * Math.sin(a) - Math.sin(c) * Math.cos(a), Math.sin(c) * Math.sin(b) * Math.sin(a) + Math.cos(c) * Math.cos(a), Math.cos(b) * Math.sin(a)] : y))
    this.reset([0, 0, 0], I); this.zero = this.leaf; this.hang = this.shown
  }
  limit(d) { if (this.o.limitType === 'None') return d; const m = this.o.maxAngleX * Math.PI / 180, c = dot(d, this.axis); return c >= Math.cos(m) ? d : add(unit(add(d, this.axis, -c)).map(x => x * Math.sin(m)), this.axis, Math.cos(m)) }
  settle(d, r, free) { const e = out(r, this.rest); if (!free) d = out(r, this.limit(into(r, d))); return dot(d, e) > .999999 ? e : d }
  aim(r) { const e = out(r, this.rest), w = this.o.gravityFalloff ? arc(e, out(r, this.shown), out(r, DOWN)) : DOWN, g = this.o.gravity * (1 - this.o.gravityFalloff * Math.max(0, -w[1])); return unit(add(e.map(x => (1 - Math.abs(g)) * x), DOWN, g)) }
  local(p, r, x) { return into(r, add(x, add(p, out(r, this.root)), -1)) }
  reset(p, r) {
    if (this.side < 0) { p = mirrorP(p); r = mirrorR(r) } this.shown = this.rest; let d; for (let i = 0; i < 20; i++) { d = this.settle(this.aim(r), r); this.shown = into(r, d) }
    this.p = p; this.r = r; this.f = 0; this.mem = [0, 0, 0]; this.x = add(add(p, out(r, this.root)), d, this.L); this.old = this.x; this.leaf = add(this.root, this.shown, this.L)
  }
  full(p, r, look) {
    const o = this.o, r0 = add(this.p, out(this.r, this.root)), r1 = add(p, out(r, this.root)); let x = this.x, old = this.old, y, mem = this.mem
    if (o.immobile) { const h = add(add(r1, out(r, into(this.r, add(x, r0, -1)))), x, -1); x = add(x, h, o.immobile); old = add(old, h, o.immobile) }
    const T = add(r1, this.aim(r), this.L)
    if (o.integrationType === 'Simplified') { const a = .99 * o.spring; mem = add(add(T, x, -1).map(v => v * (1 - a)), mem, a); y = add(x, mem, o.pull) }
    else y = mix(mix(add(x, add(x, old, -1), o.spring), T, o.pull), add(this.x, add(r1, r0, -1)), o.stiffness)
    const d = add(y, r1, -1), free = len(d) - this.L, was = len(add(this.x, r0, -1)) - this.L, base = free * was > 0 ? Math.sign(free) * Math.min(Math.abs(free), Math.abs(was)) : 0
    const l = clamp(this.L + base + o.stretchMotion * (free - base), this.L * (1 - o.maxSquish), this.L * (1 + o.maxStretch)); return { x: add(r1, this.settle(unit(d), r, look), l), old: x, mem, l }
  }
  frame(p, r, dt) {
    if (this.side < 0) { p = mirrorP(p); r = mirrorR(r) } this.f += 60 * dt; const n = Math.floor(this.f + 1e-6)
    for (let j = 0; j < n; j++) { const u = 1 / Math.max(this.f - j, 1), q = u < 1 ? mix(this.p, p, u) : p, m = u < 1 ? square(this.r.map((x, i) => x + u * (r[i] - x))) : r, s = this.full(q, m); this.x = s.x; this.old = s.old; this.mem = s.mem; this.p = q; this.r = m }
    this.f = Math.max(this.f - n, 0)
    if (this.f < 1e-5) { const d = this.local(p, r, this.x); this.shown = unit(d); return this.leaf = add(this.root, d) }
    const s = this.full(p, r, true), h = this.f / Math.max(1 - this.o.pull * (1 - this.f), 1e-9)
    this.shown = into(r, this.settle(unit(add(mix(s.old, s.x, h), add(p, out(r, this.root)), -1)), r)); return this.leaf = add(this.root, this.shown, s.l)
  }
  skin(q, a, w) { const t = add(this.root, arc(this.rest, this.shown, arc(this.hang, this.rest, add(q, this.root, -1)))), e = add(this.leaf, add(this.root, this.shown, this.L), -1); return add(add(t, q, -1).map(x => x * (a + w)), e, w) }
  moved() { return this.skin(this.tip, 0, 1) }
}
const ease = (now, goal, dt, time) => time > 0 ? now + (goal - now) * (1 - Math.exp(-dt / time)) : goal
function readout(rig, soft = 1) {
  const L = [{ at: 1, G: rig.G, up: rig.up, gain: rig.swing && rig.swing.gain, smooth: rig.smooth || 0 }, ...(rig.softer || [])]; soft = clamp(soft, 1, L[L.length - 1].at); const i = Math.max(1, L.findIndex(x => x.at >= soft)), a = L[i - 1], b = L[i]; if (!b || soft === a.at) return a
  const k = (soft - a.at) / (b.at - a.at), of = (x, y) => Array.isArray(x) ? x.map((v, j) => of(v, y[j])) : x + k * (y - x); return { at: soft, G: of(a.G, b.G), up: of(a.up, b.up), gain: a.gain && of(a.gain, b.gain), smooth: of(a.smooth, b.smooth) }
}
class Combined {
  constructor(rig, side = 1, soft = 1) { this.rig = rig; this.side = side; this.bone = new Bone(rig.bone, side); this.far = add(this.bone.root, this.bone.rest, this.bone.L); this.d = [0, 0, 0]; this.slow = this.swing = 0; this.soften(soft) }
  soften(soft) { this.now = readout(this.rig, soft) }
  read(r, arm) {
    if (this.side < 0) { r = mirrorR(r); arm = -arm } const { arm: g, swing: w, lever: h } = this.rig, { G, up, gain } = this.now, s = this.side * this.swing, d = add(this.bone.leaf, this.far, -1), u = add(into(r, [0, h, 0]), [0, h, 0], -1)
    return [0, 1, 2].map(i => dot(G[i], d) + dot(up[i], u) + (g ? g[i] * h * arm : 0) + (w ? gain[i] * h * s : 0))
  }
  reset(p, r, arm = 0) { this.bone.reset(p, r); this.slow = arm; this.swing = 0; this.d = this.read(r, arm) }
  frame(p, r, dt, arm = 0) {
    this.bone.frame(p, r, dt); const w = this.rig.swing; if (w) { this.slow = ease(this.slow, arm, dt, w.slow); this.swing = ease(this.swing, arm - this.slow, dt, w.quick) }
    return this.d = this.read(r, arm).map((x, i) => ease(this.d[i], x, dt, this.now.smooth))
  }
  skin(q, a, w) { return this.d.map(x => x * (a + w)) }
  moved() { return this.d }
}

const preset = {
  "bone": {
    "root": [
      0.0,
      0.04969,
      0.03648
    ],
    "leaf": [
      0.0,
      0.046469,
      0.120628
    ],
    "pull": 0.17764,
    "spring": 1.0,
    "stiffness": 0.0,
    "integrationType": "Advanced",
    "maxStretch": 0.0,
    "maxSquish": 0.0,
    "stretchMotion": 1.0,
    "limitType": "Angle",
    "maxAngleX": 13.77533,
    "limitRotation": [
      -2.8956338943631934,
      0.0,
      0.0
    ]
  },
  "G": [
    [
      2.26405,
      -0.26987,
      -0.21596
    ],
    [
      -0.48148,
      2.01103,
      -2.21765
    ],
    [
      -1.01228,
      0.06149,
      1.3011
    ]
  ],
  "up": [
    [
      -0.10463,
      0.00979,
      0.03476
    ],
    [
      0.02424,
      -0.08538,
      0.00606
    ],
    [
      0.04468,
      0.01897,
      -0.04785
    ]
  ],
  "lever": 0.25,
  "swing": {
    "gain": [
      -0.05924,
      0.00027,
      0.0533
    ],
    "slow": 0.35,
    "quick": 0.05
  },
  "smooth": 0.0
};

export function createPlotPhysics(side) {
  if (side !== 1 && side !== -1) throw new RangeError('Expected the left or right side of a pair.');
  return new Combined(preset, side, 1);
}
