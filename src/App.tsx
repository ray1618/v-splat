// Studio-layout: sidebar | 3D viewport | inspector

import { useEffect, useRef, useState } from "preact/hooks";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { Sidebar } from "./components/Sidebar";
import { PipelinePanel } from "./components/PipelinePanel";
import { InspectorPanel } from "./components/InspectorPanel";
import { SettingsModal } from "./components/SettingsModal";
import { PlayCanvasViewer } from "./viewer/PlayCanvasViewer";
import { CAMERA_MODES, type CameraModeName } from "./viewer/cameraControllers";
import { api, onPipelinePhase, onCheckpoint } from "./services/tauri";
import type { Orientation, PhaseStatus, Preset, Project, Settings, ToolInfo } from "./types";

const DEFAULT_BG = "#1a1a1f";

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<PlayCanvasViewer | null>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<Project | null>(null);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [stats, setStats] = useState<{ splatCount: number; fps: number } | null>(null);
  const [background, setBackground] = useState(DEFAULT_BG);
  const [orientation, setOrientation] = useState<Orientation>({ x: 0, y: 0, z: 0 });
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraModeName>("orbit");
  // Projecten die automatisch door de hele pipeline moeten (frames→colmap→brush)
  const autoChainRef = useRef<Set<string>>(new Set());

  // Init viewer + load data
  useEffect(() => {
    if (canvasRef.current && !viewerRef.current) {
      const viewer = new PlayCanvasViewer(canvasRef.current);
      viewer.onStats(setStats);
      viewer.onError((msg) => setViewerError(msg));
      viewerRef.current = viewer;
    }
    api.getToolStatus().then(setTools).catch(console.error);
    api.listProjects().then(setProjects).catch(console.error);
    api.getSettings().then(setSettings).catch(console.error);
    return () => viewerRef.current?.destroy();
  }, []);

  // Apply background color
  useEffect(() => {
    const hex = background.replace("#", "");
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    viewerRef.current?.setBackgroundColor(r, g, b);
  }, [background]);

  // Apply orientation
  useEffect(() => {
    viewerRef.current?.setOrientation(orientation.x, orientation.y, orientation.z);
  }, [orientation]);

  // Apply camera mode
  useEffect(() => {
    viewerRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  const handleSelect = (p: Project) => {
    setSelected(p);
    setOrientation(p.orientation);
  };

  const handleCreate = async (name: string, video: string | null, preset: Preset) => {
    setCreateError(null);
    try {
      const p = await api.createProject(name, video, preset);
      setProjects((prev) => [p, ...prev]);
      setSelected(p);
      // Auto-start fase "frames" als er een bronvideo is — logs verschijnen direct onderin
      if (video) {
        autoChainRef.current.add(p.id);
        setRunError(null);
        api.runPipelinePhase(p.id, "frames").catch((e) => {
          console.error("auto-start frames faalde:", e);
          setRunError(String(e));
        });
      }
    } catch (e) {
      setCreateError(String(e));
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteProject(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (selected?.id === id) setSelected(null);
  };

  // Live checkpoint reload (fase 3 brush stuurt "checkpoint" events)
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    onCheckpoint(async (e) => {
      if (selected?.id !== e.project_id) return;
      try {
        const url = api.assetUrl(e.path);
        await viewerRef.current?.loadSplat(url);
      } catch (err) {
        console.error("checkpoint load faalde:", err);
      }
    }).then((u) => (unlisten = u));
    return () => unlisten?.();
  }, [selected?.id]);

  const handleOpenSplat = async () => {
    const file = await openDialog({
      multiple: false,
      filters: [{ name: "Gaussian Splat", extensions: ["ply", "splat", "spz", "sog"] }],
    });
    if (typeof file === "string" && viewerRef.current) {
      setViewerError(null);
      try {
        const url = api.assetUrl(file);
        await viewerRef.current.loadSplat(url);
      } catch (err) {
        console.error("splat laden faalde:", err);
        setViewerError(`Kon splat niet laden: ${err}`);
      }
    }
  };

  const handleExport = async () => {
    if (!selected) return;
    const dest = await saveDialog({
      defaultPath: "v-splat-export.ply",
      filters: [{ name: "Gaussian Splat PLY", extensions: ["ply"] }],
    });
    if (!dest) return;
    try {
      const path = await api.exportSplat(selected.id, dest);
      alert(`Geëxporteerd naar:\n${path}`);
    } catch (err) {
      alert(`Export faalde: ${err}`);
    }
  };

  const handleRevealExport = async () => {
    if (!selected) return;
    const path = await api.latestExportPath(selected.id);
    if (path) {
      await revealItemInDir(path).catch(console.error);
    } else {
      alert("Nog geen export beschikbaar — draai eerst de brush fase.");
    }
  };

  // Luister naar phase events om status live te updaten
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const mapState = (s: string): "todo" | "running" | "done" | "failed" =>
      s === "done" ? "done" : s === "failed" ? "failed" : s === "running" ? "running" : "todo";
    onPipelinePhase((e) => {
      const update = (p: Project) =>
        p.id === e.project_id
          ? { ...p, phase_status: { ...p.phase_status, [e.phase]: mapState(e.state) } as Project["phase_status"] }
          : p;
      setSelected((prev) => (prev ? update(prev) : prev));
      setProjects((prev) => prev.map(update));

      if (e.state === "running") setRunError(null);
      if (e.state === "failed") setRunError(e.detail ?? `fase ${e.phase} gefaald`);
      if (e.state === "cancelled") setRunError(`fase ${e.phase} geannuleerd`);

      // Auto-chain: frames → colmap → brush (alleen voor auto-gestarte projecten)
      if (autoChainRef.current.has(e.project_id)) {
        if (e.state === "done") {
          const next: Record<string, string> = { frames: "colmap", colmap: "brush" };
          const nxt = next[e.phase];
          if (nxt) {
            setRunError(null);
            api.runPipelinePhase(e.project_id, nxt).catch((err) => {
              console.error("auto-chain faalde:", err);
              setRunError(String(err));
            });
          }
          if (e.phase === "brush") {
            autoChainRef.current.delete(e.project_id);
            // Laad final.ply in de viewer (bovenop de live checkpoints)
            api.latestExportPath(e.project_id)
              .then((p) => {
                if (p && viewerRef.current) {
                  return viewerRef.current.loadSplat(api.assetUrl(p));
                }
              })
              .catch((err) => console.error("final.ply laden faalde:", err));
          }
        }
        if (e.state === "failed" || e.state === "cancelled") {
          autoChainRef.current.delete(e.project_id);
        }
      }
    }).then((u) => (unlisten = u));
    return () => unlisten?.();
  }, []);

  const handleRunPhase = async (phase: string) => {
    if (!selected) return;
    setRunError(null);
    try {
      await api.runPipelinePhase(selected.id, phase);
    } catch (e) {
      console.error(e);
      setRunError(String(e));
    }
  };

  const handlePresetChange = (preset: Preset) => {
    if (!selected) return;
    setSelected({ ...selected, preset });
  };

  return (
    <div class="app">
      <Sidebar
        projects={projects}
        selectedId={selected?.id ?? null}
        onSelect={handleSelect}
        onCreate={handleCreate}
        onDelete={handleDelete}
        onOpenSplat={handleOpenSplat}
        createError={createError}
        onClearError={() => setCreateError(null)}
      />

      <main class="main-area">
        {runError && (
          <div class="run-error" onClick={() => setRunError(null)}>
            ⚠ {runError} — klik om te sluiten
          </div>
        )}
        <div class="viewport-wrap">
          <canvas ref={canvasRef} class="viewport" />
          {stats && (
            <div class="stats-overlay">
              {stats.splatCount.toLocaleString("nl-NL")} splats · {stats.fps} FPS
            </div>
          )}
          {viewerError && (
            <div class="viewer-error" onClick={() => setViewerError(null)}>
              ⚠ {viewerError} — klik om te sluiten
            </div>
          )}
          <button class="settings-btn" onClick={() => setShowSettings(true)} title="Instellingen">
            ⚙
          </button>
          <div class="camera-mode-toggle">
            {CAMERA_MODES.map((m) => (
              <button
                key={m.id}
                class={cameraMode === m.id ? "btn small active" : "btn small"}
                onClick={() => setCameraMode(m.id)}
                title={m.id === "fly" ? "WASD/arrows bewegen, Q/E omhoog/omlaag, muisdrag kijkt" : "Muisdrag draait, scroll zoomt"}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <PipelinePanel
          projectId={selected?.id ?? null}
          phaseStatus={selected ? (selected.phase_status as PhaseStatus) : null}
          preset={selected?.preset ?? "gebalanceerd"}
          onPresetChange={handlePresetChange}
          onRunPhase={handleRunPhase}
          onCancel={() => selected && api.cancelPipeline(selected.id)}
        />
      </main>

      <InspectorPanel
        orientation={orientation}
        onOrientationChange={setOrientation}
        stats={stats}
        onExport={handleExport}
        onRevealExport={handleRevealExport}
        onResetCamera={() => viewerRef.current?.resetCamera()}
        background={background}
        onBackgroundChange={setBackground}
      />

      <SettingsModal
        open={showSettings}
        tools={tools}
        settings={settings}
        onClose={() => setShowSettings(false)}
        onSave={(s) => api.saveSettings(s)}
      />
    </div>
  );
}
