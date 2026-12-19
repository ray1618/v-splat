// Voortgang van de lopende pipeline bovenin de viewport

import type { Preset } from "../types";
import { PRESET_PARAMS } from "../types";

export interface Progress {
  projectId: string;
  phase: string;
  line: string;
  step: number | null;
}

const PHASE_LABEL: Record<string, string> = {
  frames: "1/3 Frames uit video halen",
  colmap: "2/3 Camera poses berekenen (COLMAP)",
  brush: "3/3 Splat trainen (Brush)",
};

interface Props {
  progress: Progress;
  preset: Preset;
}

export function ProgressOverlay({ progress, preset }: Props) {
  const total = PRESET_PARAMS[preset].steps;
  const showSteps = progress.phase === "brush";
  const pct =
    showSteps && progress.step
      ? Math.min(100, Math.round((progress.step / total) * 100))
      : null;

  return (
    <div class="progress-overlay">
      <div class="progress-title">
        <span class="progress-spinner" />
        {PHASE_LABEL[progress.phase] ?? progress.phase}
      </div>
      {showSteps && (
        <div class="progress-detail">
          {progress.step
            ? `Checkpoint stap ${progress.step.toLocaleString("nl-NL")} / ${total.toLocaleString("nl-NL")}`
            : `Wachten op eerste checkpoint (elke ${PRESET_PARAMS[preset].exportEvery.toLocaleString("nl-NL")} steps)…`}
        </div>
      )}
      {pct !== null && (
        <div class="progress-bar">
          <div class="progress-bar-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
      {progress.line && <div class="progress-line">{progress.line}</div>}
    </div>
  );
}
