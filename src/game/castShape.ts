/**
 * The cast a game shapes: the colour the frame is pulled toward as the game raises `RenderLook.cast`, in any colours and ranges. The
 * engine's own chase cast is one fixed mild tint (`CHASE_TINT`); a game that gives a `LookCast` writes the cast instead: the multiply
 * and the lift, how far the frame is desaturated, and a gradient map (a ramp of up to four colours over the frame's brightness) mixed
 * in by `rampShare`. With none given (`castShape: null`) the engine's own is drawn, bit for bit.
 *
 * On the tier with no post chain (the material path) the lift and the ramp's own colours are not drawn: the ramp's three colours at a
 * dark, a middle and a bright brightness set the three bands of the colour curves, and the tint acts through the frame's exposure.
 */
import { luma, type Rgb } from "./colour.js";

/** The most stops a ramp has: the shader's, and the post uniforms', hold four. */
export const CAST_STOPS_MOST = 4;

/** One colour of the ramp: `at` is linear display brightness, 0 to 1 (the grade's luminance before the sRGB encode). */
export type CastStop = { at: number; colour: Rgb };

/**
 * A cast. `tint` multiplies each channel and `lift` is added (as the engine's own cast does), both linear; `saturation` is how much of
 * the colour is kept (1 as it is, 0 grey), applied before the ramp; `ramp` is 0 to 4 stops in increasing `at`; `rampShare` is how far
 * the frame is taken to the ramp's colour at its brightness, 0 to 1.
 */
export type LookCast = { tint: Rgb; lift: Rgb; saturation: number; ramp: readonly CastStop[]; rampShare: number };

/**
 * The gradient map: below the first stop its colour, above the last its colour, between two stops linear in `at`; with no stops, grey
 * `l`. Writes `out` and returns it.
 */
export function rampAt(shape: LookCast, l: number, out: Rgb): Rgb {
  const ramp = shape.ramp;
  const n = ramp.length;
  if (n === 0) {
    out.r = l;
    out.g = l;
    out.b = l;
    return out;
  }
  const first = ramp[0] as CastStop;
  if (l <= first.at) return copy(first.colour, out);
  for (let i = 1; i < n; i++) {
    const a = ramp[i - 1] as CastStop;
    const b = ramp[i] as CastStop;
    if (l < b.at) {
      const t = (l - a.at) / (b.at - a.at);
      out.r = a.colour.r + (b.colour.r - a.colour.r) * t;
      out.g = a.colour.g + (b.colour.g - a.colour.g) * t;
      out.b = a.colour.b + (b.colour.b - a.colour.b) * t;
      return out;
    }
  }
  return copy((ramp[n - 1] as CastStop).colour, out);
}

function copy(c: Rgb, out: Rgb): Rgb {
  out.r = c.r;
  out.g = c.g;
  out.b = c.b;
  return out;
}

function mixInto(a: Rgb, b: Rgb, t: number, out: Rgb): void {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
}

/**
 * `a` to `b` by `t`, channel by channel (tint, lift, saturation, rampShare, and each stop's colour and place by index), written into
 * `out`, whose ramp's stops are made the first time it is given a ramp of that many and reused after: a call allocates nothing once
 * `out` has them. The two ramps must hold the same number of stops.
 */
export function mixCast(a: LookCast, b: LookCast, t: number, out: LookCast): LookCast {
  if (a.ramp.length !== b.ramp.length) throw new Error("mixCast: both casts must have the same number of stops");
  mixInto(a.tint, b.tint, t, out.tint);
  mixInto(a.lift, b.lift, t, out.lift);
  out.saturation = a.saturation + (b.saturation - a.saturation) * t;
  out.rampShare = a.rampShare + (b.rampShare - a.rampShare) * t;
  const ramp = out.ramp as CastStop[];
  while (ramp.length < a.ramp.length) ramp.push({ at: 0, colour: { r: 0, g: 0, b: 0 } });
  ramp.length = a.ramp.length;
  for (let i = 0; i < ramp.length; i++) {
    const sa = a.ramp[i] as CastStop;
    const sb = b.ramp[i] as CastStop;
    const so = ramp[i] as CastStop;
    so.at = sa.at + (sb.at - sa.at) * t;
    mixInto(sa.colour, sb.colour, t, so.colour);
  }
  return out;
}

/** A cast with its ramp room made, to hand `mixCast` as `out`. */
export function emptyCast(): LookCast {
  return { tint: { r: 1, g: 1, b: 1 }, lift: { r: 0, g: 0, b: 0 }, saturation: 1, ramp: [], rampShare: 0 };
}

/**
 * What the frame's exposure is multiplied by on the material path, where the tint cannot multiply the colour: the tint's own
 * brightness, by how far the cast has come (`cast`, 0 to 1). 1 at cast 0 or a white tint.
 */
export function castExposure(shape: LookCast, cast: number): number {
  return 1 + (luma(shape.tint) - 1) * cast;
}
