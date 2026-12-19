// Unit tests voor de pure camera-animatie (ease-in-out + lerp over tijd)

import { describe, it, expect } from "vitest";
import {
  DEFAULT_CAMERA_ANIM_DURATION,
  easeInOut,
  sampleCameraAnimation,
  startCameraAnimation,
  type CameraPose,
} from "./cameraAnimation";

const FROM: CameraPose = { position: [0, 0, 0], target: [10, 10, 10] };
const TO: CameraPose = { position: [10, 4, -6], target: [0, 0, 0] };

describe("easeInOut (smoothstep)", () => {
  it("start en eind zijn exact 0 en 1", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
  });

  it("midden is 0.5 en symmetrisch (slow in = slow out)", () => {
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(0.25)).toBeCloseTo(1 - easeInOut(0.75));
  });

  it("clamped buiten [0,1] en monotoon stijgend", () => {
    expect(easeInOut(-0.5)).toBe(0);
    expect(easeInOut(1.5)).toBe(1);
    let prev = -1;
    for (let i = 0; i <= 100; i++) {
      const v = easeInOut(i / 100);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it("slow in: beginsnelheid is 0 (eerste stap klein)", () => {
    // bij t=0.1 is smoothstep 0.028 — veel minder dan lineair 0.1
    expect(easeInOut(0.1)).toBeLessThan(0.05);
  });
});

describe("camera animatie over 2 seconden", () => {
  it("duurt exact DEFAULT_CAMERA_ANIM_DURATION", () => {
    expect(DEFAULT_CAMERA_ANIM_DURATION).toBe(2);
  });

  it("start = from, na 2s = to en done", () => {
    const anim = startCameraAnimation(FROM, TO, 2);
    const first = sampleCameraAnimation(anim, 0);
    expect(first.pose.position).toEqual([0, 0, 0]);
    expect(first.done).toBe(false);

    // 120 frames van 1/60s ≈ 2s (float: 1.9999…) — loep tot done, mag max 1 frame over 2s
    let sample = first;
    let frames = 0;
    while (!sample.done && frames < 200) {
      sample = sampleCameraAnimation(anim, 1 / 60);
      frames++;
    }
    expect(sample.done).toBe(true);
    expect(frames).toBeLessThanOrEqual(121);
    expect(sample.pose.position[0]).toBeCloseTo(10);
    expect(sample.pose.position[1]).toBeCloseTo(4);
    expect(sample.pose.position[2]).toBeCloseTo(-6);
    expect(sample.pose.target[0]).toBeCloseTo(0);
  });

  it("midden van de animatie (1s) is het gemiddelde (eased 0.5)", () => {
    const anim = startCameraAnimation(FROM, TO, 2);
    let sample = sampleCameraAnimation(anim, 0);
    for (let i = 0; i < 60; i++) sample = sampleCameraAnimation(anim, 1 / 60); // 1s
    expect(sample.done).toBe(false);
    expect(sample.pose.position[0]).toBeCloseTo(5); // lerp(0,10,0.5)
    expect(sample.pose.target[1]).toBeCloseTo(5); // lerp(10,0,0.5)
  });

  it("slow in: na 0.2s (10%) is al minder dan 10% van de weg afgelegd", () => {
    const anim = startCameraAnimation(FROM, TO, 2);
    let sample = sampleCameraAnimation(anim, 0);
    for (let i = 0; i < 12; i++) sample = sampleCameraAnimation(anim, 1 / 60); // 0.2s
    const progress = sample.pose.position[0] / 10; // 0..1 van 0→10
    expect(progress).toBeLessThan(0.1);
    expect(progress).toBeGreaterThan(0);
  });

  it("negatieve dt telt niet mee", () => {
    const anim = startCameraAnimation(FROM, TO, 2);
    const s = sampleCameraAnimation(anim, -1);
    expect(s.pose.position).toEqual([0, 0, 0]);
    expect(s.done).toBe(false);
  });

  it("duration wordt minimaal 0.001 (geen deling door nul)", () => {
    const anim = startCameraAnimation(FROM, TO, 0);
    const s = sampleCameraAnimation(anim, 1);
    expect(s.done).toBe(true);
  });
});
