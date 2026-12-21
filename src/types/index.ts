// Gedeelde types tussen frontend en backend (JSON via Tauri commands)

export type Preset = "snel" | "gebalanceerd" | "detail";

export type PhaseState = "todo" | "running" | "done" | "failed";

export interface PhaseStatus {
  frames: PhaseState;
  colmap: PhaseState;
  brush: PhaseState;
}

export interface PhaseTiming {
  started_at: string;
  duration_ms: number | null;
}

export interface PhaseTimingMap {
  frames: PhaseTiming | null;
  colmap: PhaseTiming | null;
  brush: PhaseTiming | null;
}

export interface Orientation {
  x: number;
  y: number;
  z: number;
}

export interface CameraState {
  mode: "orbit" | "fly";
  position: [number, number, number];
  target: [number, number, number];
}

export interface HorizonEstimate {
  x: number;
  y: number;
  z: number;
  up: [number, number, number];
  method: string;
  images: number;
}

export interface Project {
  id: string;
  name: string;
  source_video: string | null;
  created_at: string;
  preset: Preset;
  phase_status: PhaseStatus;
  orientation: Orientation;
  camera: CameraState | null;
  used_preset: Preset | null;
  phase_timing: PhaseTimingMap;
  size_bytes: number;
  frame_count: number;
  /** Relatief pad van de thumbnail binnen de projectmap ("thumbnail.jpg"), null als die niet bestaat. */
  thumbnail: string | null;
  dir: string;
}

export interface ToolInfo {
  name: string;
  found: boolean;
  path: string | null;
  version: string | null;
}

export interface Settings {
  projects_dir: string;
  tool_overrides: Record<string, string>;
}

export interface PipelineLogEvent {
  project_id: string;
  phase: string;
  line: string;
}

export interface CheckpointEvent {
  project_id: string;
  path: string;
}

export const PRESET_LABELS: Record<Preset, string> = {
  snel: "Fast (~70 frames, 5k steps)",
  gebalanceerd: "Balanced (~140 frames, 15k steps)",
  detail: "Detailed (~240 frames, 30k steps)",
};

export const PRESET_PARAMS: Record<
  Preset,
  { frames: number; maxWidth: number; steps: number; exportEvery: number }
> = {
  snel: { frames: 70, maxWidth: 1080, steps: 5000, exportEvery: 1000 },
  gebalanceerd: {
    frames: 140,
    maxWidth: 1600,
    steps: 15000,
    exportEvery: 2500,
  },
  detail: { frames: 240, maxWidth: 2160, steps: 30000, exportEvery: 5000 },
};
