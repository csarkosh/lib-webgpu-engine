import { describe, expect, it } from "vitest";
import { CAST_STOPS_MOST, castExposure, emptyCast, mixCast, rampAt, type LookCast } from "../../src/game/castShape.js";
import { luma, type Rgb } from "../../src/game/colour.js";
import { CHASE_LIFT, CHASE_TINT, gradeRecordUnder } from "../../src/game/gradeParams.js";
import { CAST_BAND_AT, curveSettingsUnder } from "../../src/game/materialGrade.js";
import { gradeUniforms } from "../../src/game/postFrame.js";
import { planSections, sections } from "../../src/game/lite/postChain.js";
import { ENGINE_LOOK } from "../../src/game/gameLook.js";
import { passLayout } from "../../src/game/lite/postWgsl.js";
import { WEATHER_PRESETS, gradeUnder, saturationUnder, type WeatherParams } from "../../src/game/weather.js";

const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const RED_BLACK: LookCast = {
  tint: { r: 1.1, g: 0.5, b: 0.4 }, lift: { r: 0.01, g: 0, b: 0 }, saturation: 0.6, rampShare: 0.8,
  ramp: [{ at: 0, colour: BLACK }, { at: 0.5, colour: { r: 1, g: 0, b: 0 } }, { at: 1, colour: { r: 1, g: 1, b: 1 } }],
};
const pick = (c: Rgb): number[] => [c.r, c.g, c.b];

describe("the gradient map", () => {
  it("is each stop's colour at it, linear between, held outside, and grey with no stops", () => {
    const out = { r: 9, g: 9, b: 9 };
    const at = (l: number): number[] => pick(rampAt(RED_BLACK, l, out));
    const got = [-0.1, 0, 0.25, 0.5, 0.75, 1, 2].map(at);
    expect(got).toEqual([[0, 0, 0], [0, 0, 0], [0.5, 0, 0], [1, 0, 0], [1, 0.5, 0.5], [1, 1, 1], [1, 1, 1]]);
    expect(pick(rampAt({ ...RED_BLACK, ramp: [] }, 0.3, out))).toEqual([0.3, 0.3, 0.3]);
    expect(CAST_STOPS_MOST).toBe(4);
  });
});

describe("mixing two casts", () => {
  const other: LookCast = {
    tint: { r: 0.5, g: 1, b: 0.2 }, lift: { r: 0, g: 0.02, b: 0 }, saturation: 1, rampShare: 0,
    ramp: [{ at: 0.1, colour: { r: 1, g: 1, b: 1 } }, { at: 0.6, colour: BLACK }, { at: 0.9, colour: { r: 0, g: 1, b: 0 } }],
  };
  it("is a plus a quarter of the way to b in every field", () => {
    const out = mixCast(RED_BLACK, other, 0.25, emptyCast());
    const near = (a: number, b: number): number => a + 0.25 * (b - a);
    const want = {
      tint: { r: near(1.1, 0.5), g: near(0.5, 1), b: near(0.4, 0.2) }, lift: { r: near(0.01, 0), g: near(0, 0.02), b: 0 },
      saturation: near(0.6, 1), rampShare: near(0.8, 0),
      ramp: [
        { at: near(0, 0.1), colour: { r: near(0, 1), g: near(0, 1), b: near(0, 1) } },
        { at: near(0.5, 0.6), colour: { r: near(1, 0), g: 0, b: 0 } },
        { at: near(1, 0.9), colour: { r: near(1, 0), g: near(1, 1), b: near(1, 0) } },
      ],
    };
    expect(out).toEqual(want);
  });
  it("throws where the stop counts differ", () => {
    expect(() => mixCast(RED_BLACK, { ...other, ramp: other.ramp.slice(1) }, 0.5, emptyCast())).toThrow(/same number of stops/);
  });
  it("allocates nothing on a second call into the same out", () => {
    const out = mixCast(RED_BLACK, other, 0.25, emptyCast());
    const ramp = out.ramp;
    const stops = [...out.ramp];
    const tint = out.tint;
    mixCast(RED_BLACK, other, 0.75, out);
    expect(out.ramp === ramp && out.tint === tint && out.ramp.every((s, i) => s === stops[i])).toBe(true);
  });
});

describe("the post chain's uniforms for the cast", () => {
  const record = (chase: number, shape: LookCast | null) => gradeRecordUnder(WEATHER_PRESETS.clear, 12, 0, 0, 0, undefined, chase, undefined, 1, shape);
  it("are the 0.2.74 values for the engine's own cast, and the no-op values for the new fields", () => {
    const got = [0, 0.4, 1].map((s) => {
      const u = gradeUniforms(record(s, null), 640, 360, 0, false);
      return [[...u.chaseTint], [...u.chaseLift], [...u.castShape], [...u.castStop0, ...u.castStop1, ...u.castStop2, ...u.castStop3]];
    });
    const want = [0, 0.4, 1].map((s) => [[0.9, 0.64, 0.7, s], [0.0108, 0.0028, 0.0052], [1, 0, 0, 0], new Array(16).fill(0)]);
    expect(got).toEqual(want);
    expect([CHASE_TINT.r, CHASE_TINT.g, CHASE_TINT.b, CHASE_LIFT.r, CHASE_LIFT.g, CHASE_LIFT.b]).toEqual([0.9, 0.64, 0.7, 0.0108, 0.0028, 0.0052]);
  });
  it("are the shape's tint, lift, saturation, share, count and packed stops", () => {
    const u = gradeUniforms(record(0.7, RED_BLACK), 640, 360, 0, false);
    expect([[...u.chaseTint], [...u.chaseLift], [...u.castShape], [...u.castStop0], [...u.castStop1], [...u.castStop2], [...u.castStop3]]).toEqual([
      [1.1, 0.5, 0.4, 0.7], [0.01, 0, 0], [0.6, 0.8, 3, 0], [0, 0, 0, 0], [1, 0, 0, 0.5], [1, 1, 1, 1], [0, 0, 0, 0],
    ]);
  });
});

describe("the colour curves on the material path", () => {
  const weathers: WeatherParams[] = [WEATHER_PRESETS.clear, WEATHER_PRESETS.overcast, WEATHER_PRESETS.eerie];
  it("are the engine's own, as they were, with no shape", () => {
    const got = [];
    const want = [];
    for (const w of weathers) {
      const g = gradeUnder(w);
      for (const chase of [0, 0.5, 1]) {
        got.push(curveSettingsUnder(w, chase, null));
        want.push({
          globalSaturation: saturationUnder(w),
          shadows: { hue: g.shadowsHue + (345 - g.shadowsHue) * chase, density: g.shadowsDensity + 50 * chase, saturation: g.shadowsSaturation },
          midtones: { hue: g.midtonesHue, density: g.midtonesDensity, saturation: g.midtonesSaturation },
          highlights: { hue: g.highlightsHue, density: g.highlightsDensity, saturation: g.highlightsSaturation },
        });
      }
    }
    expect(got).toEqual(want);
    expect(curveSettingsUnder(WEATHER_PRESETS.clear, 0.5)).toEqual(curveSettingsUnder(WEATHER_PRESETS.clear, 0.5, null));
  });
  it("take the ramp's hue and saturation per band at chase 1, and the weather's own at 0", () => {
    const w = WEATHER_PRESETS.overcast;
    const g = gradeUnder(w);
    const out = { r: 0, g: 0, b: 0 };
    const hsb = (l: number): { hue: number; sat: number } => {
      const c = rampAt(RED_BLACK, l, out);
      const max = Math.max(c.r, c.g, c.b);
      const d = max - Math.min(c.r, c.g, c.b);
      const hue = d === 0 ? 0 : max === c.r ? 60 * (((c.g - c.b) / d + 6) % 6) : max === c.g ? 60 * ((c.b - c.r) / d + 2) : 60 * ((c.r - c.g) / d + 4);
      return { hue, sat: max === 0 ? 0 : (d / max) * 100 };
    };
    // A shaped cast's settings are written into one record, so each is copied before the next call.
    const one = structuredClone(curveSettingsUnder(w, 1, RED_BLACK));
    const zero = structuredClone(curveSettingsUnder(w, 0, RED_BLACK));
    const half = structuredClone(curveSettingsUnder(w, 0.5, RED_BLACK));
    const bands = ["shadows", "midtones", "highlights"] as const;
    const wantOne = bands.map((_, i) => { const h = hsb(CAST_BAND_AT[i] as number); return [h.hue, h.sat * RED_BLACK.rampShare]; });
    expect(CAST_BAND_AT).toEqual([0.15, 0.5, 0.85]);
    expect(bands.map((b) => [one[b].hue, one[b].density])).toEqual(wantOne);
    expect(one.globalSaturation).toBe(saturationUnder(w) * RED_BLACK.saturation);
    expect(zero).toEqual(curveSettingsUnder(w, 0, null));
    const own = [[g.shadowsHue, g.shadowsDensity], [g.midtonesHue, g.midtonesDensity], [g.highlightsHue, g.highlightsDensity]];
    const wantHalf = bands.map((_, i) => [(own[i]![0]! + wantOne[i]![0]!) / 2, (own[i]![1]! + wantOne[i]![1]!) / 2]);
    const gotHalf = bands.map((b) => [half[b].hue, half[b].density]);
    expect(gotHalf.flat().map((x, i) => Math.abs(x - wantHalf.flat()[i]!) < 1e-9)).toEqual(new Array(6).fill(true));
    expect(half.globalSaturation).toBeCloseTo(saturationUnder(w) * (1 + (RED_BLACK.saturation - 1) * 0.5), 12);
  });
  it("move the material path's exposure by the tint's brightness by the cast", () => {
    const l = luma(RED_BLACK.tint);
    expect([castExposure(RED_BLACK, 0), castExposure(RED_BLACK, 1), castExposure(RED_BLACK, 0.5)]).toEqual([1, l, 1 + (l - 1) * 0.5]);
  });
});

describe("the chain's uniforms with the cast in the grade", () => {
  it("fit the grade's sections as the chain builds them, and leave every other pass as it was", () => {
    const records = sections({ halation: true, lens: true, paint: true } as never, ENGINE_LOOK, false, false);
    const plan = planSections(records as never);
    const grade = plan.parts.get("grade")!;
    expect([grade.layout.bytes <= 768, grade.layout.bytes > 512]).toEqual([true, true]);
    expect(grade.layout.bytes).toBe(passLayout(records.grade as never).bytes);
    // The passes before the grade keep the offsets they had: each section a pass takes is 256 bytes from the start.
    const before = ["depth", "farSoft", "taa", "taaSharpen", "paint"].map((n) => plan.parts.get(n)!.offset % 256);
    expect(before).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("the ramp as the shader reads it", () => {
  // grade.fragment.wgsl's castRamp and castSegment, statement for statement, on the packed stops.
  const shader = (stops: { at: number; colour: Rgb }[], l: number): number[] => {
    const n = stops.length;
    if (n < 0.5) return [l, l, l];
    const s = (i: number): number[] => [...pick(stops[i]!.colour), stops[i]!.at];
    let r = s(0).slice(0, 3);
    const segment = (a: number[], b: number[]): void => {
      if (l > a[3]!) {
        const t = Math.min(Math.max((l - a[3]!) / Math.max(b[3]! - a[3]!, 1e-6), 0), 1);
        r = [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * t);
      }
    };
    if (n > 1.5) segment(s(0), s(1));
    if (n > 2.5) segment(s(1), s(2));
    if (n > 3.5) segment(s(2), s(3));
    return r;
  };
  it("is rampAt, for one to four stops", () => {
    const all = [
      { at: 0.1, colour: { r: 0.1, g: 0.2, b: 0.3 } }, { at: 0.35, colour: { r: 1, g: 0, b: 0 } },
      { at: 0.6, colour: { r: 0, g: 1, b: 0.5 } }, { at: 0.9, colour: { r: 1, g: 1, b: 1 } },
    ];
    const out = { r: 0, g: 0, b: 0 };
    const diffs: number[] = [];
    for (let n = 1; n <= 4; n++) {
      const stops = all.slice(0, n);
      for (let i = -2; i <= 22; i++) {
        const l = i / 20;
        const a = pick(rampAt({ ...RED_BLACK, ramp: stops }, l, out));
        const b = shader(stops, l);
        for (let k = 0; k < 3; k++) diffs.push(Math.abs(a[k]! - b[k]!));
      }
    }
    expect(Math.max(...diffs)).toBeLessThan(1e-12);
  });
});
