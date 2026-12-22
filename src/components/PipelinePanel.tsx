// Pipeline fases, presets, live logs

import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { CircleCheck, CircleX, Hourglass, Play, RotateCw } from "lucide-preact";
import type { PhaseStatus, PhaseTimingMap, Preset } from "../types";
import { PRESET_LABELS } from "../types";
import { formatDuration } from "../format";
import { onPipelineLog, subscribe } from "../services/tauri";

interface Props {
  projectId: string | null;
  phaseStatus: PhaseStatus | null;
  phaseTiming: PhaseTimingMap | null;
  preset: Preset;
  onPresetChange: (p: Preset) => void;
  onRunPhase: (phase: string) => void;
  onRerunAll: () => void;
  onCancel: () => void;
}

const PHASES = [
  { key: "frames", label: "1. Frame extraction (ffmpeg)" },
  { key: "colmap", label: "2. Camera poses (COLMAP)" },
  { key: "brush", label: "3. Splat training (Brush)" },
];

const STATE_BADGE: Record<string, { icon: JSX.Element; label: string }> = {
  todo: { icon: <Hourglass size={12} />, label: "To do" },
  running: { icon: <Play size={12} />, label: "Running" },
  done: { icon: <CircleCheck size={12} />, label: "Done" },
  failed: { icon: <CircleX size={12} />, label: "Failed" },
};

/** Som van de durations van alle fases met een afgeronde timing. */
function totalDuration(timing: PhaseTimingMap | null): string {
  if (!timing) return "—";
  const total = (["frames", "colmap", "brush"] as const).reduce(
    (acc, k) => acc + (timing[k]?.duration_ms ?? 0),
    0,
  );
  return total > 0 ? formatDuration(total) : "—";
}

export function PipelinePanel({
  projectId,
  phaseStatus,
  phaseTiming,
  preset,
  onPresetChange,
  onRunPhase,
  onRerunAll,
  onCancel,
}: Props) {
  const [logs, setLogs] = useState<string[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!projectId) return;
    return subscribe(
      onPipelineLog((e) => {
        if (e.project_id === projectId) {
          setLogs((prev) => [...prev, `[${e.phase}] ${e.line}`]);
        }
      }),
    );
  }, [projectId]);

  useEffect(() => {
    logRef.current?.scrollTo(0, logRef.current.scrollHeight);
  }, [logs]);

  if (!projectId || !phaseStatus) {
    return (
      <div class="pipeline-panel empty-panel">
        <p>Select a project to start the pipeline</p>
      </div>
    );
  }

  return (
    <div class="pipeline-panel">
      <div class="pipeline-header">
        <label>
          Preset:
          <select
            value={preset}
            onChange={(e) =>
              onPresetChange((e.target as HTMLSelectElement).value as Preset)
            }
          >
            {Object.entries(PRESET_LABELS).map(([key, label]) => (
              <option value={key}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      <div class="phases">
        {PHASES.map((phase) => {
          const state = phaseStatus[phase.key as keyof PhaseStatus];
          const timing = phaseTiming?.[phase.key as keyof PhaseTimingMap];
          const dur =
            timing?.duration_ms != null
              ? ` · ${formatDuration(timing.duration_ms)}`
              : "";
          return (
            <div class="phase-row" key={phase.key}>
              <span class="phase-label">{phase.label}</span>
              <span class={`badge ${state}`}>
                {STATE_BADGE[state].icon} {STATE_BADGE[state].label}
                {state === "done" && dur}
              </span>
              <button
                class="btn small"
                disabled={state === "running"}
                onClick={() => onRunPhase(phase.key)}
              >
                {state === "done" ? "Re-run" : "Start"}
              </button>
            </div>
          );
        })}
        <div class="phase-row">
          <span class="phase-label">Total (last run)</span>
          <span class="badge total">{totalDuration(phaseTiming)}</span>
          <button
            class="btn small primary"
            disabled={
              phaseStatus.frames === "running" ||
              phaseStatus.colmap === "running" ||
              phaseStatus.brush === "running"
            }
            onClick={() => {
              if (
                window.confirm(
                  "Re-run everything with the current preset?\n\nframes/, colmap/ and exports/ will be cleared and all phases restart (frames → colmap → brush).",
                )
              ) {
                onRerunAll();
              }
            }}
            title="Re-run frames → colmap → brush (output will be cleared)"
          >
            <RotateCw size={13} /> Run all
          </button>
        </div>
        <button class="btn danger" onClick={onCancel}>
          Cancel
        </button>
      </div>

      <div class="log-window" ref={logRef}>
        {logs.length === 0 ? (
          <p class="log-empty">Log output appears here…</p>
        ) : (
          logs.map((l, i) => (
            <div class="log-line" key={i}>
              {l}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
