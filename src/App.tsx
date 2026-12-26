// Studio-layout: sidebar | 3D viewport | inspector

import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentType } from "preact";
import type { LucideProps } from "lucide-preact";
import { Expand, Orbit, Plane, TriangleAlert, X } from "lucide-preact";
import {
  open as openDialog,
  save as saveDialog,
} from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { getVersion } from "@tauri-apps/api/app";
import { Sidebar } from "./components/Sidebar";
import { PipelinePanel } from "./components/PipelinePanel";
import { InspectorPanel } from "./components/InspectorPanel";
import { SettingsModal } from "./components/SettingsModal";
import {
  THEMES,
  THEME_NAMES,
  applyTheme,
  getTheme,
  type ThemeName,
} from "./themes";
import { ProgressOverlay, type Progress } from "./components/ProgressOverlay";
import { FrameBrowser } from "./components/FrameBrowser";
import { ConfirmDeleteModal } from "./components/ConfirmDeleteModal";
import { HelpModal } from "./components/HelpModal";
import { PlayCanvasViewer } from "./viewer/PlayCanvasViewer";
import { CAMERA_MODES, type CameraModeName } from "./viewer/cameraControllers";
import {
  api,
  onPipelinePhase,
  onCheckpoint,
  onPipelineLog,
  debugLog,
  subscribe,
} from "./services/tauri";
import type {
  CameraState,
  Orientation,
  PhaseStatus,
  Preset,
  Project,
  Settings,
  ToolInfo,
} from "./types";
import { PRESET_LABELS } from "./types";
import { resetCameraTitle } from "./viewportButtons";

const DEFAULT_BG = "#1a1a1f";

const MODE_ICONS: Record<CameraModeName, ComponentType<LucideProps>> = {
  orbit: Orbit,
  fly: Plane,
};

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportWrapRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PlayCanvasViewer | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  /** Frame-browser modus: null = 3D-viewer, anders index in de frame-lijst. */
  const [browser, setBrowser] = useState<{
    frames: string[];
    index: number;
  } | null>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<Project | null>(null);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [theme, setTheme] = useState<ThemeName>(getTheme());
  /** Project dat in de verwijder-modal staat (null = modal dicht). */
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  // Thema bij opstarten toepassen (inline vars + data-theme)
  useEffect(() => {
    applyTheme(theme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [stats, setStats] = useState<{
    splatCount: number;
    fps: number;
  } | null>(null);
  const [background, setBackground] = useState(DEFAULT_BG);
  const [orientation, setOrientation] = useState<Orientation>({
    x: 0,
    y: 0,
    z: 0,
  });
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraModeName>("orbit");
  const [invertY, setInvertY] = useState(true);
  const [horizonInfo, setHorizonInfo] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  // Projecten die automatisch door de hele pipeline moeten (frames→colmap→brush)
  const autoChainRef = useRef<Set<string>>(new Set());
  const [progress, setProgress] = useState<Progress | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selected?.id ?? null;
  const selectedRef = useRef<Project | null>(null);
  selectedRef.current = selected;
  const saveViewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));

    debugLog(`UI gestart — build ${__BUILD_TIME__}`);
    const onErr = (e: ErrorEvent) => debugLog(`window.error: ${e.message}`);
    const onRej = (e: PromiseRejectionEvent) =>
      debugLog(`unhandledrejection: ${e.reason}`);
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);

    // Autotest: V_SPLAT_AUTOTEST=<video> → maak project aan en draai de pipeline
    api.autotestVideo().then((video) => {
      if (video) {
        debugLog(`AUTOTEST start met ${video}`);
        handleCreateRef.current?.(`autotest-${Date.now()}`, video, "snel");
      }
    });

    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
      viewerRef.current?.destroy();
    };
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
    viewerRef.current?.setOrientation(
      orientation.x,
      orientation.y,
      orientation.z,
    );
  }, [orientation]);

  // Apply camera mode
  useEffect(() => {
    viewerRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  // Apply muis-invert (omhoog/omlaag)
  useEffect(() => {
    viewerRef.current?.setInvertY(invertY);
  }, [invertY]);

  // Fullscreen: sync knop met fullscreenchange; F togglet, Esc sluit (native + fallback)
  const toggleFullscreen = () => {
    const el = viewportWrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    const onFsChange = () =>
      setIsFullscreen(document.fullscreenElement != null);
    const onKey = (e: KeyboardEvent) => {
      // Cmd+, = settings togglen (werkt ook in invoervelden)
      if (e.metaKey && e.key === ",") {
        e.preventDefault();
        setShowSettings((v) => !v);
        return;
      }
      // Cmd+? = help (macOS-standaard)
      if (e.metaKey && (e.key === "?" || (e.shiftKey && e.key === "/"))) {
        e.preventDefault();
        setShowHelp((v) => !v);
        return;
      }
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "f" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "Escape" && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Frame-browser: ←/→ bladeren, Esc sluit (alleen als browser open en niet in input)
  useEffect(() => {
    if (!browser) return;
    viewerRef.current?.setInputEnabled(false);
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setBrowser((b) =>
          b
            ? { ...b, index: (b.index - 1 + b.frames.length) % b.frames.length }
            : b,
        );
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setBrowser((b) =>
          b ? { ...b, index: (b.index + 1) % b.frames.length } : b,
        );
      } else if (e.key === "Escape" && !document.fullscreenElement) {
        setBrowser(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      viewerRef.current?.setInputEnabled(true);
    };
  }, [browser != null]);

  // Esc sluit de help-modal
  useEffect(() => {
    if (!showHelp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowHelp(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showHelp]);

  // Esc sluit de verwijder-modal
  useEffect(() => {
    if (!deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDeleteTarget(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleteTarget != null]);

  /** Open de frame-browser voor het geselecteerde project (als er frames zijn). */
  const handleShowFrames = async () => {
    if (!selected) return;
    try {
      const frames = await api.listFrames(selected.id);
      if (frames.length > 0) setBrowser({ frames, index: 0 });
    } catch (e) {
      debugLog(`list_frames faalde: ${e}`);
      setRunError(String(e));
    }
  };

  const handleSelect = (p: Project) => {
    setSelected(p);
    setOrientation(p.orientation);
    setHorizonInfo(null);
    setBrowser(null); // frame-browser sluit bij projectwissel
    // Herstel opgeslagen camera-startpositie (anders default)
    if (p.camera) viewerRef.current?.applyCameraState(p.camera);
    else viewerRef.current?.resetCamera();
    // Laad de recentste export als die er al is; anders leeg preview
    api
      .latestExportPath(p.id)
      .then((path) => {
        if (selectedIdRef.current !== p.id) return; // intussen ander project geselecteerd
        if (path && viewerRef.current) {
          debugLog(`select ${p.id} → laad export ${path}`);
          return viewerRef.current.loadSplat(api.assetUrl(path));
        }
        viewerRef.current?.clearSplat();
      })
      .catch((e) => debugLog(`select ${p.id} → export laden faalde: ${e}`));
  };

  /** Sla camera-startpositie + oriëntatie op in project.json en update state. */
  const handleSaveView = async (
    camera: CameraState | null,
    orientation: Orientation,
  ) => {
    if (!selected) return;
    try {
      const updated = await api.saveView(selected.id, camera, orientation);
      setSelected(updated);
      setProjects((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
      );
      debugLog(
        `view opgeslagen voor ${selected.id} (camera=${camera ? camera.mode : "ongewijzigd"})`,
      );
    } catch (e) {
      debugLog(`saveView faalde: ${e}`);
      setRunError(String(e));
    }
  };

  const handleSaveCamera = () => {
    if (!viewerRef.current) return;
    handleSaveView(viewerRef.current.getCameraState(), orientation);
  };

  const handleOrientationChange = (o: Orientation) => {
    setOrientation(o);
    // persist gedebounced (slider sleept → niet bij elke tick wegschrijven)
    if (saveViewTimer.current) clearTimeout(saveViewTimer.current);
    saveViewTimer.current = setTimeout(() => {
      if (selectedIdRef.current) {
        api
          .saveView(
            selectedIdRef.current,
            selectedRef.current?.camera ?? null,
            o,
          )
          .catch((e) => debugLog(`oriëntatie opslaan faalde: ${e}`));
      }
    }, 500);
  };

  const handleResetCamera = () => {
    if (selected?.camera && viewerRef.current) {
      // Geanimeerd (2s, ease-in-out) terug naar de opgeslagen startpositie
      viewerRef.current.animateToCameraState(selected.camera);
    } else {
      viewerRef.current?.resetCamera();
    }
  };

  /** Zet de splat waterpas: oriëntatie uit de COLMAP camera-poses (wordt ook opgeslagen). */
  const handleAutoHorizon = async () => {
    if (!selected) return;
    try {
      const h = await api.estimateHorizon(selected.id);
      handleOrientationChange({ x: h.x, y: h.y, z: h.z });
      const how =
        h.method === "camera-plane"
          ? "camera path plane"
          : "average camera orientation";
      setHorizonInfo(`Leveled via ${how} (${h.images} cameras)`);
      debugLog(
        `auto horizon ${selected.id}: (${h.x}, ${h.y}, ${h.z}) via ${h.method}`,
      );
    } catch (e) {
      setHorizonInfo(null);
      setRunError(String(e));
    }
  };

  const handleCreate = async (
    name: string,
    video: string | null,
    preset: Preset,
  ) => {
    setCreateError(null);
    debugLog(`handleCreate name=${name} video=${video} preset=${preset}`);
    try {
      const p = await api.createProject(name, video, preset);
      debugLog(`project aangemaakt id=${p.id}`);
      setProjects((prev) => [p, ...prev]);
      setSelected(p);
      // Auto-start fase "frames" als er een bronvideo is — logs verschijnen direct onderin
      if (video) {
        autoChainRef.current.add(p.id);
        setRunError(null);
        debugLog(`auto-start frames voor ${p.id}`);
        api.runPipelinePhase(p.id, "frames").catch((e) => {
          debugLog(`auto-start frames faalde: ${e}`);
          setRunError(String(e));
        });
      }
    } catch (e) {
      debugLog(`createProject faalde: ${e}`);
      setCreateError(String(e));
    }
  };
  const handleCreateRef = useRef(handleCreate);
  handleCreateRef.current = handleCreate;

  /** Open de verwijder-modal (bevestiging); való delete gebeurt pas na Confirm. */
  const handleDeleteRequest = (p: Project) => setDeleteTarget(p);

  const handleDeleteConfirm = async () => {
    const p = deleteTarget;
    if (!p) return;
    setDeleteTarget(null);
    debugLog(`delete project ${p.name} (${p.id})`);
    await api.deleteProject(p.id);
    setProjects((prev) => prev.filter((x) => x.id !== p.id));
    if (selected?.id === p.id) setSelected(null);
  };

  const handleRename = async (id: string, name: string) => {
    try {
      const updated = await api.renameProject(id, name);
      setProjects((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
      );
      if (selected?.id === updated.id) setSelected(updated);
    } catch (e) {
      setRunError(String(e));
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      const copy = await api.duplicateProject(id);
      debugLog(`duplicate ${id} → ${copy.id} (${copy.name})`);
      setProjects((prev) => [copy, ...prev]);
      setSelected(copy);
    } catch (e) {
      setRunError(String(e));
    }
  };

  // Live checkpoint reload (fase 3 brush stuurt "checkpoint" events)
  useEffect(
    () =>
      subscribe(
        onCheckpoint(async (e) => {
          const step = Number(/export_(\d+)\.ply$/.exec(e.path)?.[1]);
          if (!Number.isNaN(step)) {
            setProgress((prev) =>
              prev && prev.projectId === e.project_id
                ? { ...prev, step }
                : prev,
            );
          }
          debugLog(
            `EVENT checkpoint ${e.path} (selected=${selectedIdRef.current === e.project_id})`,
          );
          if (selectedIdRef.current !== e.project_id) return;
          try {
            await viewerRef.current?.loadSplat(api.assetUrl(e.path));
            debugLog(`checkpoint geladen in viewer`);
          } catch (err) {
            debugLog(`checkpoint load faalde: ${err}`);
          }
        }),
      ),
    [],
  );

  // Laatste logregel per project voor de voortgangsoverlay
  useEffect(
    () =>
      subscribe(
        onPipelineLog((e) =>
          setProgress((prev) =>
            prev && prev.projectId === e.project_id
              ? { ...prev, line: e.line }
              : prev,
          ),
        ),
      ),
    [],
  );

  const handleOpenSplat = async () => {
    const file = await openDialog({
      multiple: false,
      filters: [
        { name: "Gaussian Splat", extensions: ["ply", "splat", "spz", "sog"] },
      ],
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
      alert(`Exported to:\n${path}`);
    } catch (err) {
      alert(`Export failed: ${err}`);
    }
  };

  const handleRevealExport = async () => {
    if (!selected) return;
    const path = await api.latestExportPath(selected.id);
    if (path) {
      await revealItemInDir(path).catch(console.error);
    } else {
      alert("No export available yet — run the brush phase first.");
    }
  };

  // Luister naar phase events om status live te updaten
  useEffect(() => {
    const mapState = (s: string): "todo" | "running" | "done" | "failed" =>
      s === "done"
        ? "done"
        : s === "failed"
          ? "failed"
          : s === "running"
            ? "running"
            : "todo";
    return subscribe(
      onPipelinePhase((e) => {
        debugLog(
          `EVENT pipeline-phase ${e.phase}=${e.state} project=${e.project_id} chain=${autoChainRef.current.has(e.project_id)} detail=${e.detail ?? ""}`,
        );
        const update = (p: Project) =>
          p.id === e.project_id
            ? {
                ...p,
                phase_status: {
                  ...p.phase_status,
                  [e.phase]: mapState(e.state),
                } as Project["phase_status"],
              }
            : p;
        setSelected((prev) => (prev ? update(prev) : prev));
        setProjects((prev) => prev.map(update));

        // Na COLMAP heeft de backend de horizon (oriëntatie) automatisch gezet → herladen
        if (e.phase === "colmap" && e.state === "done") {
          api
            .openProject(e.project_id)
            .then((fresh) => {
              setProjects((prev) =>
                prev.map((p) => (p.id === fresh.id ? fresh : p)),
              );
              if (selectedIdRef.current === fresh.id) {
                setSelected(fresh);
                setOrientation(fresh.orientation);
                setHorizonInfo("Horizon set automatically after COLMAP");
              }
            })
            .catch((err) =>
              debugLog(`project herladen na colmap faalde: ${err}`),
            );
        }

        const chained = autoChainRef.current.has(e.project_id);
        if (e.state === "running") {
          setProgress({
            projectId: e.project_id,
            phase: e.phase,
            line: "",
            step: null,
            startedAt: Date.now(),
          });
        } else if (e.state === "done" && chained && e.phase !== "brush") {
          setProgress((prev) =>
            prev ? { ...prev, line: e.detail ?? "" } : prev,
          );
        } else {
          setProgress((prev) =>
            prev?.projectId === e.project_id ? null : prev,
          );
        }

        if (e.state === "running") setRunError(null);
        if (e.state === "failed")
          setRunError(e.detail ?? `phase ${e.phase} failed`);
        if (e.state === "cancelled") setRunError(`phase ${e.phase} cancelled`);

        // Auto-chain: frames → colmap → brush (alleen voor auto-gestarte projecten)
        if (autoChainRef.current.has(e.project_id)) {
          if (e.state === "done") {
            const next: Record<string, string> = {
              frames: "colmap",
              colmap: "brush",
            };
            const nxt = next[e.phase];
            if (nxt) {
              setRunError(null);
              debugLog(`auto-chain → ${nxt}`);
              api.runPipelinePhase(e.project_id, nxt).catch((err) => {
                debugLog(`auto-chain ${nxt} faalde: ${err}`);
                setRunError(String(err));
              });
            }
            if (e.phase === "brush") {
              autoChainRef.current.delete(e.project_id);
              // Laad final.ply in de viewer (bovenop de live checkpoints)
              api
                .latestExportPath(e.project_id)
                .then((p) => {
                  debugLog(`final export: ${p}`);
                  if (p && viewerRef.current) {
                    return viewerRef.current.loadSplat(api.assetUrl(p));
                  }
                })
                .then(() => debugLog("final splat geladen in viewer"))
                .catch((err) => debugLog(`final.ply laden faalde: ${err}`));
            }
          }
          if (e.state === "failed" || e.state === "cancelled") {
            autoChainRef.current.delete(e.project_id);
          }
        }
      }),
    );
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

  /** Alles opnieuw: frames → colmap → brush (auto-chain), output-mappen worden per fase gewist. */
  const handleRerunAll = () => {
    if (!selected) return;
    autoChainRef.current.add(selected.id);
    setRunError(null);
    setProgress({
      projectId: selected.id,
      phase: "frames",
      line: "alles opnieuw gestart",
      step: null,
      startedAt: Date.now(),
    });
    debugLog(`rerun-all voor ${selected.id}`);
    api.runPipelinePhase(selected.id, "frames").catch((e) => {
      debugLog(`rerun-all faalde: ${e}`);
      setRunError(String(e));
    });
  };

  const handlePresetChange = (preset: Preset) => {
    if (!selected) return;
    setSelected({ ...selected, preset });
    // Preset direct persisteren in project.json (bij herladen blijft de keuze staan)
    api
      .saveView(selected.id, null, null, preset)
      .then((updated) => {
        setProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)),
        );
        debugLog(`preset opgeslagen: ${selected.id} → ${preset}`);
      })
      .catch((e) => debugLog(`preset opslaan faalde: ${e}`));
  };

  return (
    <div class="app">
      <Sidebar
        version={version}
        projects={projects}
        selectedId={selected?.id ?? null}
        onSelect={handleSelect}
        onCreate={handleCreate}
        onDeleteRequest={handleDeleteRequest}
        onRename={handleRename}
        onDuplicate={handleDuplicate}
        onOpenSplat={handleOpenSplat}
        onOpenSettings={() => setShowSettings(true)}
        onOpenHelp={() => setShowHelp(true)}
        createError={createError}
        onClearError={() => setCreateError(null)}
      />

      <main class="main-area">
        {runError && (
          <div class="run-error" onClick={() => setRunError(null)}>
            <TriangleAlert size={13} /> {runError} — click to dismiss
          </div>
        )}
        <div class="viewport-wrap" ref={viewportWrapRef}>
          <div class={browser ? "viewport-canvas hidden" : "viewport-canvas"}>
            <canvas ref={canvasRef} class="viewport" />
          </div>
          {browser && (
            <FrameBrowser
              frames={browser.frames}
              index={browser.index}
              onIndexChange={(i) =>
                setBrowser((b) => (b ? { ...b, index: i } : b))
              }
              onClose={() => setBrowser(null)}
            />
          )}
          {!browser && !selected && (
            <div class="viewport-empty">
              <img
                src="/v-splat-logo-txt.webp"
                class="viewport-empty-logo"
                alt="V-Splat"
              />
              <div class="viewport-empty-title">No project selected</div>
              <div class="viewport-empty-hint">
                Create a new project (+) or pick one from the list to load its
                splat here.
              </div>
            </div>
          )}
          {!browser && stats && selected && (
            <div class="stats-overlay">
              {stats.splatCount.toLocaleString("en-US")} splats · {stats.fps}{" "}
              FPS
            </div>
          )}
          {!browser && progress && progress.projectId === selected?.id && (
            <ProgressOverlay progress={progress} preset={selected.preset} />
          )}
          {!browser && viewerError && (
            <div class="viewer-error" onClick={() => setViewerError(null)}>
              <TriangleAlert size={13} /> {viewerError} — click to dismiss
            </div>
          )}
          {!browser && (
            <div class="viewport-actions">
              <button
                class="viewport-btn reset-camera-btn"
                onClick={handleResetCamera}
                title={resetCameraTitle(selected?.camera != null)}
              >
                ⌂
              </button>
              <button
                class="viewport-btn fullscreen-btn"
                onClick={toggleFullscreen}
                title={
                  isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen (F)"
                }
              >
                {isFullscreen ? <X size={16} /> : <Expand size={16} />}
              </button>
            </div>
          )}
          {!browser && selected && (
            <div
              class="preset-badge"
              title={
                selected.used_preset
                  ? `Splat made with: ${PRESET_LABELS[selected.used_preset]}${
                      selected.used_preset !== selected.preset
                        ? `\nSelected: ${PRESET_LABELS[selected.preset]} (not run yet)`
                        : ""
                    }`
                  : `Preset selected: ${PRESET_LABELS[selected.preset]} (no splat made yet)`
              }
            >
              {selected.used_preset
                ? `Splat: ${PRESET_LABELS[selected.used_preset].split(" ")[0]}`
                : `Preset: ${PRESET_LABELS[selected.preset].split(" ")[0]}`}
              {selected.used_preset &&
                selected.used_preset !== selected.preset && (
                  <div class="preset-badge-warn">
                    Selected: {PRESET_LABELS[selected.preset].split(" ")[0]} —
                    not run yet
                  </div>
                )}
            </div>
          )}
          {!browser && selected && (
            <div class="camera-mode-toggle">
              {CAMERA_MODES.map((m) => {
                const Icon = MODE_ICONS[m.id];
                return (
                  <button
                    key={m.id}
                    class={
                      cameraMode === m.id ? "btn small active" : "btn small"
                    }
                    onClick={() => setCameraMode(m.id)}
                    title={
                      m.id === "fly"
                        ? "WASD/arrows to move, Q/E up/down, mouse-drag to look"
                        : "Drag to orbit, scroll to zoom"
                    }
                  >
                    <Icon size={13} /> {m.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <PipelinePanel
          projectId={selected?.id ?? null}
          phaseStatus={selected ? (selected.phase_status as PhaseStatus) : null}
          phaseTiming={selected?.phase_timing ?? null}
          preset={selected?.preset ?? "gebalanceerd"}
          onPresetChange={handlePresetChange}
          onRunPhase={handleRunPhase}
          onRerunAll={handleRerunAll}
          onCancel={() => selected && api.cancelPipeline(selected.id)}
        />
      </main>

      <InspectorPanel
        project={
          selected
            ? {
                id: selected.id,
                name: selected.name,
                dir: selected.dir,
                source_video: selected.source_video,
                size_bytes: selected.size_bytes,
                frame_count: selected.frame_count,
                created_at: selected.created_at,
              }
            : null
        }
        onShowFrames={handleShowFrames}
        orientation={orientation}
        onOrientationChange={handleOrientationChange}
        stats={stats}
        onExport={handleExport}
        onRevealExport={handleRevealExport}
        onSaveCamera={handleSaveCamera}
        invertY={invertY}
        onInvertYChange={setInvertY}
        onAutoHorizon={handleAutoHorizon}
        canAutoHorizon={selected?.phase_status.colmap === "done"}
        horizonInfo={horizonInfo}
        background={background}
        onBackgroundChange={setBackground}
      />

      <HelpModal open={showHelp} onClose={() => setShowHelp(false)} />

      <ConfirmDeleteModal
        projectName={deleteTarget?.name ?? null}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />

      <SettingsModal
        open={showSettings}
        theme={theme}
        onThemeChange={(t) => {
          setTheme(t);
          applyTheme(t);
          debugLog(`theme → ${t}`);
        }}
        tools={tools}
        settings={settings}
        onClose={() => setShowSettings(false)}
        onSave={(s) => api.saveSettings(s)}
      />
    </div>
  );
}
