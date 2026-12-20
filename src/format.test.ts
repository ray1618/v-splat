import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration } from "./format";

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

  it("hours above one hour", () => {
    expect(formatDuration(3_600_000)).toBe("1h 00m");
    expect(formatDuration(3_840_000)).toBe("1h 04m");
  });

  it("rondt af en is nooit negatief", () => {
    expect(formatDuration(1_499)).toBe("1s");
    expect(formatDuration(-5)).toBe("0s");
  });
});

describe("formatBytes", () => {
  it("bytes onder 1 KB", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
  });

  it("KB / MB / GB", () => {
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(182 * 1024 * 1024)).toBe("182 MB");
    expect(formatBytes(Math.round(1.5 * 1024 * 1024 * 1024))).toBe("1.5 GB");
  });

  it("rondt netjes af", () => {
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(100 * 1024)).toBe("100 KB");
  });
});
