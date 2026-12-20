// Camera, oriëntatie-fix, stats, export

import type { Orientation, ViewerStats } from "./types-local";

interface Props {
  orientation: Orientation;
  onOrientationChange: (o: Orientation) => void;
  stats: ViewerStats | null;
  onExport: () => void;
  onRevealExport: () => void;
  onResetCamera: () => void;
  onSaveCamera: () => void;
  hasSavedCamera: boolean;
  invertY: boolean;
  onInvertYChange: (v: boolean) => void;
  onAutoHorizon: () => void;
  canAutoHorizon: boolean;
  horizonInfo: string | null;
  background: string;
  onBackgroundChange: (hex: string) => void;
}

export function InspectorPanel({
  orientation,
  onOrientationChange,
  stats,
  onExport,
  onRevealExport,
  onResetCamera,
  onSaveCamera,
  hasSavedCamera,
  invertY,
  onInvertYChange,
  onAutoHorizon,
  canAutoHorizon,
  horizonInfo,
  background,
  onBackgroundChange,
}: Props) {
  const slider = (axis: keyof Orientation) => (
    <label class="slider-row">
      <span>Rotatie {axis.toUpperCase()}</span>
      <input
        type="range"
        min={-180}
        max={180}
        step={0.1}
        value={orientation[axis]}
        onInput={(e) =>
          onOrientationChange({
            ...orientation,
            [axis]: Number((e.target as HTMLInputElement).value),
          })
        }
      />
      <span class="slider-value">{orientation[axis]}°</span>
    </label>
  );

  return (
    <div class="inspector-panel">
      <h3>Inspector</h3>

      <section>
        <h4>Oriëntatie</h4>
        {slider("x")}
        {slider("y")}
        {slider("z")}
        <button
          class="btn small"
          onClick={onAutoHorizon}
          disabled={!canAutoHorizon}
          title={
            canAutoHorizon
              ? "Zet de splat waterpas op basis van de camera-standen uit COLMAP"
              : "Beschikbaar zodra fase 2 (COLMAP) klaar is"
          }
        >
          🧭 Auto horizon
        </button>
        {horizonInfo && <span class="form-hint">{horizonInfo}</span>}
      </section>

      <section>
        <h4>Weergave</h4>
        <label class="color-row">
          <span>Achtergrond</span>
          <input
            type="color"
            value={background}
            onInput={(e) =>
              onBackgroundChange((e.target as HTMLInputElement).value)
            }
          />
        </label>
        <button
          class="btn small"
          onClick={onSaveCamera}
          title="Huidige camera-positie opslaan als startpositie van dit project"
        >
          📷 Startpositie opslaan
        </button>
        <button class="btn small" onClick={onResetCamera}>
          {hasSavedCamera ? "Terug naar startpositie" : "Reset camera"}
        </button>
        <label class="checkbox-row">
          <input
            type="checkbox"
            checked={invertY}
            onChange={(e) =>
              onInvertYChange((e.target as HTMLInputElement).checked)
            }
          />
          <span>invert muis Y (omhoog = omlaag kijken)</span>
        </label>
        {stats && (
          <div class="stats">
            <span>Splats: {stats.splatCount.toLocaleString("nl-NL")}</span>
            <span>FPS: {stats.fps}</span>
          </div>
        )}
      </section>

      <section>
        <h4>Export</h4>
        <button class="btn primary" onClick={onExport}>
          Exporteer .ply…
        </button>
        <button class="btn small" onClick={onRevealExport}>
          Toon recentste export in Finder
        </button>
      </section>
    </div>
  );
}
