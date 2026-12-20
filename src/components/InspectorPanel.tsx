// Camera, oriëntatie-fix, stats, export

import type { Orientation, ViewerStats } from "./types-local";
import { formatBytes } from "../format";

interface Props {
  project: {
    name: string;
    dir: string;
    source_video: string | null;
    size_bytes: number;
    frame_count: number;
    created_at: string;
  } | null;
  onShowFrames: () => void;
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
  project,
  onShowFrames,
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
      <span>Rotation {axis.toUpperCase()}</span>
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

      {project && (
        <section>
          <h4>Project</h4>
          <div class="project-info">
            <div>
              <span>Name</span>
              <span>{project.name}</span>
            </div>
            <div>
              <span>Size</span>
              <span>{formatBytes(project.size_bytes)}</span>
            </div>
            <div>
              <span>Created</span>
              <span>
                {new Date(project.created_at).toLocaleDateString("en-US")}
              </span>
            </div>
            <div>
              <span>Video</span>
              <span class="path-cell" title={project.source_video ?? ""}>
                {project.source_video
                  ? project.source_video.split("/").pop()
                  : "—"}
              </span>
            </div>
            <div>
              <span>Path</span>
              <span class="path-cell" title={project.dir}>
                {project.dir}
              </span>
            </div>
          </div>
          <button
            class="btn small"
            onClick={onShowFrames}
            disabled={project.frame_count === 0}
            title={
              project.frame_count > 0
                ? `Browse the ${project.frame_count} extracted frames in the preview (arrow keys to navigate)`
                : "No frames yet — run phase 1 (frames) first"
            }
          >
            🖼 Frames ({project.frame_count})
          </button>
        </section>
      )}

      <section>
        <h4>Orientation</h4>
        {slider("x")}
        {slider("y")}
        {slider("z")}
        <button
          class="btn small"
          onClick={onAutoHorizon}
          disabled={!canAutoHorizon}
          title={
            canAutoHorizon
              ? "Level the splat based on the camera poses from COLMAP"
              : "Available once phase 2 (COLMAP) is done"
          }
        >
          🧭 Auto horizon
        </button>
        {horizonInfo && <span class="form-hint">{horizonInfo}</span>}
      </section>

      <section>
        <h4>View</h4>
        <label class="color-row">
          <span>Background</span>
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
          title="Save the current camera position as this project's start position"
        >
          📷 Save start position
        </button>
        <button class="btn small" onClick={onResetCamera}>
          {hasSavedCamera ? "Back to start position" : "Reset camera"}
        </button>
        <label class="checkbox-row">
          <input
            type="checkbox"
            checked={invertY}
            onChange={(e) =>
              onInvertYChange((e.target as HTMLInputElement).checked)
            }
          />
          <span>invert mouse Y</span>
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
          Export .ply…
        </button>
        <button class="btn small" onClick={onRevealExport}>
          Show latest export in Finder
        </button>
      </section>
    </div>
  );
}
