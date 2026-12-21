import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: vi.fn(
    (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
  ),
}));

import { convertFileSrc } from "@tauri-apps/api/core";
import { thumbnailUrl } from "./thumbnail";
import type { Project } from "./types";

function makeProject(thumbnail: string | null): Project {
  return {
    id: "abc",
    name: "Test",
    source_video: null,
    created_at: "2026-12-21T00:00:00Z",
    preset: "snel",
    phase_status: { frames: "todo", colmap: "todo", brush: "todo" },
    orientation: { x: 0, y: 0, z: 0 },
    camera: null,
    used_preset: null,
    phase_timing: { frames: null, colmap: null, brush: null },
    size_bytes: 0,
    frame_count: 0,
    thumbnail,
    dir: "/home/user/Movies/V-Splat/abc",
  };
}

describe("thumbnailUrl", () => {
  it("null zonder thumbnail", () => {
    expect(thumbnailUrl(makeProject(null))).toBeNull();
    expect(convertFileSrc).not.toHaveBeenCalled();
  });

  it("bouwt asset-URL van dir + thumbnail", () => {
    const url = thumbnailUrl(makeProject("thumbnail.jpg"));
    expect(convertFileSrc).toHaveBeenCalledWith(
      "/home/user/Movies/V-Splat/abc/thumbnail.jpg",
    );
    expect(url).toBe(
      "asset://localhost/" +
        encodeURIComponent("/home/user/Movies/V-Splat/abc/thumbnail.jpg"),
    );
  });
});
