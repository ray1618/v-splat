// Typed wrappers rond Tauri invoke() en events

import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import type { Project, Preset, Settings, ToolInfo, PipelineLogEvent, CheckpointEvent } from "../types";

export const api = {
  getToolStatus: () => invoke<ToolInfo[]>("get_tool_status"),
  listProjects: () => invoke<Project[]>("list_projects"),
  createProject: (name: string, sourceVideo: string | null, preset: Preset) =>
    invoke<Project>("create_project", { name, sourceVideo, preset }),
  deleteProject: (id: string) => invoke<void>("delete_project", { id }),
  openProject: (id: string) => invoke<Project>("open_project", { id }),
  runPipelinePhase: (projectId: string, phase: string) =>
    invoke<void>("run_pipeline_phase", { projectId, phase }),
  cancelPipeline: (projectId: string) => invoke<void>("cancel_pipeline", { projectId }),
  loadSplatFile: (path: string) => invoke<string>("load_splat_file", { path }),
  exportSplat: (projectId: string, dest: string) => invoke<string>("export_splat", { projectId, dest }),
  latestExportPath: (projectId: string) => invoke<string | null>("latest_export_path", { projectId }),
  /** Asset-protocol URL voor een lokaal bestand (voor de PlayCanvas viewer). */
  assetUrl: (path: string) => convertFileSrc(path),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
};

export interface PhaseEvent {
  project_id: string;
  phase: string;
  state: string;
  detail: string | null;
}

export async function onPipelineLog(
  handler: (event: PipelineLogEvent) => void
): Promise<UnlistenFn> {
  return listen<PipelineLogEvent>("pipeline-log", (e) => handler(e.payload));
}

export async function onPipelinePhase(
  handler: (event: PhaseEvent) => void
): Promise<UnlistenFn> {
  return listen<PhaseEvent>("pipeline-phase", (e) => handler(e.payload));
}

export async function onCheckpoint(
  handler: (event: CheckpointEvent) => void
): Promise<UnlistenFn> {
  return listen<CheckpointEvent>("checkpoint", (e) => handler(e.payload));
}
