import { describe, expect, it } from "vitest";
import { formatDuration } from "./format";

describe("formatDuration", () => {
  it("seconden onder een minuut", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(59_400)).toBe("59s");
  });

  it("minuten en seconden", () => {
    expect(formatDuration(60_000)).toBe("1m 00s");
    expect(formatDuration(133_000)).toBe("2m 13s");
    expect(formatDuration(3_599_000)).toBe("59m 59s");
  });

  it("uren boven een uur", () => {
    expect(formatDuration(3_600_000)).toBe("1u 00m");
    expect(formatDuration(3_840_000)).toBe("1u 04m");
  });

  it("rondt af en is nooit negatief", () => {
    expect(formatDuration(1_499)).toBe("1s");
    expect(formatDuration(-5)).toBe("0s");
  });
});
