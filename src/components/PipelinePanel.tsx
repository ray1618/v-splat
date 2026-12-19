// Pipeline fases, presets, live logs

import { useEffect, useRef, useState } from "preact/hooks";
import type { PhaseStatus, Preset } from "../types";
import { PRESET_LABELS } from "../types";
import { onPipelineLog, subscribe } from "../services/tauri";

interface Props {
  projectId: string | null;
  phaseStatus: PhaseStatus | null;
  preset: Preset;
  onPresetChange: (p: Preset) => void;
  onRunPhase: (phase: string) => void;
  onCancel: () => void;
}

const PHASES = [
  { key: "frames", label: "1. Frames extractie (ffmpeg)" },
  { key: "colmap", label: "2. Camera poses (COLMAP)" },
  { key: "brush", label: "3. Splat training (Brush)" },
];

const STATE_BADGE: Record<string, string> = {
  todo: "⏳ Todo",
  running: "▶ Running",
  done: "✅ Klaar",
  failed: "❌ Mislukt",
};

export function PipelinePanel({
  projectId,
  phaseStatus,
  preset,
  onPresetChange,
  onRunPhase,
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
        <p>Selecteer een project om de pipeline te starten</p>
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
          return (
            <div class="phase-row" key={phase.key}>
              <span class="phase-label">{phase.label}</span>
              <span class={`badge ${state}`}>{STATE_BADGE[state]}</span>
              <button
                class="btn small"
                disabled={state === "running"}
                onClick={() => onRunPhase(phase.key)}
              >
                {state === "done" ? "Opnieuw" : "Start"}
              </button>
            </div>
          );
        })}
        <button class="btn danger" onClick={onCancel}>
          Annuleren
        </button>
      </div>

      <div class="log-window" ref={logRef}>
        {logs.length === 0 ? (
          <p class="log-empty">Log output verschijnt hier…</p>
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
