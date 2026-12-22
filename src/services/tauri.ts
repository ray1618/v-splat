// Typed wrappers rond Tauri invoke() en events

import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import type {
  Project,
  Preset,
  Settings,
  ToolInfo,
  PipelineLogEvent,
  CheckpointEvent,
  CameraState,
  Orientation,
  HorizonEstimate,
} from "../types";

export const api = {
  getToolStatus: () => invoke<ToolInfo[]>("get_tool_status"),
  listProjects: () => invoke<Project[]>("list_projects"),
  createProject: (name: string, sourceVideo: string | null, preset: Preset) =>
    invoke<Project>("create_project", { name, sourceVideo, preset }),
  deleteProject: (id: string) => invoke<void>("delete_project", { id }),
  renameProject: (projectId: string, name: string) =>
    invoke<Project>("rename_project", { projectId, name }),
  duplicateProject: (projectId: string) =>
    invoke<Project>("duplicate_project", { projectId }),
  openProject: (id: string) => invoke<Project>("open_project", { id }),
  runPipelinePhase: (projectId: string, phase: string) =>
    invoke<void>("run_pipeline_phase", { projectId, phase }),
  cancelPipeline: (projectId: string) =>
    invoke<void>("cancel_pipeline", { projectId }),
  loadSplatFile: (path: string) => invoke<string>("load_splat_file", { path }),
  exportSplat: (projectId: string, dest: string) =>
    invoke<string>("export_splat", { projectId, dest }),
  latestExportPath: (projectId: string) =>
    invoke<string | null>("latest_export_path", { projectId }),
  /** Alle geëxtraheerde frame-paden (gesorteerd) voor de frame-browser. */
  listFrames: (projectId: string) =>
    invoke<string[]>("list_frames", { projectId }),
  /** Asset-protocol URL voor een lokaal bestand (voor de PlayCanvas viewer). */
  assetUrl: (path: string) => convertFileSrc(path),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) =>
    invoke<void>("save_settings", { settings }),
  autotestVideo: () => invoke<string | null>("autotest_video"),
  /** Oriëntatie (graden) die de splat waterpas zet, geschat uit de COLMAP camera-poses. */
  estimateHorizon: (projectId: string) =>
    invoke<HorizonEstimate>("estimate_horizon", { projectId }),
  /** Sla camera-startpositie, oriëntatie en/of preset op in project.json. Geeft het bijgewerkte project terug. */
  saveView: (
    projectId: string,
    camera: CameraState | null,
    orientation: Orientation | null,
    preset?: Preset,
  ) => invoke<Project>("save_view", { projectId, camera, orientation, preset }),
};

/** Stuur een debugregel naar de terminal (fire-and-forget). */
export function debugLog(message: string) {
  invoke("debug_log", { message }).catch(() => {});
}

async function listenLogged<T>(
  name: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  try {
    const un = await listen<T>(name, (e) => handler(e.payload));
    debugLog(`listen("${name}") OK`);
    return un;
  } catch (err) {
    debugLog(`listen("${name}") FAILED: ${err}`);
    throw err;
  }
}

export interface PhaseEvent {
  project_id: string;
  phase: string;
  state: string;
  detail: string | null;
}

/** Koppel een async listen() aan een useEffect-cleanup zonder lek als cleanup eerder komt dan de listen. */
export function subscribe(listening: Promise<UnlistenFn>): () => void {
  let active = true;
  let unlisten: UnlistenFn | undefined;
  listening
    .then((u) => {
      if (active) unlisten = u;
      else u();
    })
    .catch(() => {});
  return () => {
    active = false;
    unlisten?.();
  };
}

export async function onPipelineLog(
  handler: (event: PipelineLogEvent) => void,
): Promise<UnlistenFn> {
  return listenLogged<PipelineLogEvent>("pipeline-log", handler);
}

export async function onPipelinePhase(
  handler: (event: PhaseEvent) => void,
): Promise<UnlistenFn> {
  return listenLogged<PhaseEvent>("pipeline-phase", handler);
}

export async function onCheckpoint(
  handler: (event: CheckpointEvent) => void,
): Promise<UnlistenFn> {
  return listenLogged<CheckpointEvent>("checkpoint", handler);
}
