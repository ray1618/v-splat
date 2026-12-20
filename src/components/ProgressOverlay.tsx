// Voortgang van de lopende pipeline bovenin de viewport

import type { Preset } from "../types";
import { PRESET_PARAMS } from "../types";
import { formatDuration } from "../format";
import { useEffect, useState } from "preact/hooks";

export interface Progress {
  projectId: string;
  phase: string;
  line: string;
  step: number | null;
  startedAt: number;
}

const PHASE_LABEL: Record<string, string> = {
  frames: "1/3 Extracting frames from video",
  colmap: "2/3 Computing camera poses (COLMAP)",
  brush: "3/3 Training splat (Brush)",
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

  // Live elapsed-teller (tikt elke seconde)
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    setElapsed(Date.now() - progress.startedAt);
    const t = setInterval(
      () => setElapsed(Date.now() - progress.startedAt),
      1000,
    );
    return () => clearInterval(t);
  }, [progress.startedAt]);

  return (
    <div class="progress-overlay">
      <div class="progress-title">
        <span class="progress-spinner" />
        {PHASE_LABEL[progress.phase] ?? progress.phase}
      </div>
      {showSteps && (
        <div class="progress-detail">
          {progress.step
            ? `Checkpoint step ${progress.step.toLocaleString("en-US")} / ${total.toLocaleString("en-US")}`
            : `Waiting for first checkpoint (every ${PRESET_PARAMS[preset].exportEvery.toLocaleString("en-US")} steps)…`}
        </div>
      )}
      <div class="progress-detail">Running for: {formatDuration(elapsed)}</div>
      {pct !== null && (
        <div class="progress-bar">
          <div class="progress-bar-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
      {progress.line && <div class="progress-line">{progress.line}</div>}
    </div>
  );
}
