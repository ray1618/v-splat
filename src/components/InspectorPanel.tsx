// Inspector rechts: inklapbare secties (PROJECT / ORIENTATION / VIEW / EXPORT) volgens designs/splat-ui-redesign-voorstel.tsx

import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { Orientation, ViewerStats } from "./types-local";
import { Camera, ChevronRight, Compass, Images } from "lucide-preact";
import { formatBytes } from "../format";

interface Props {
  project: {
    id: string;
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
  onSaveCamera: () => void;
  invertY: boolean;
  onInvertYChange: (v: boolean) => void;
  onAutoHorizon: () => void;
  canAutoHorizon: boolean;
  horizonInfo: string | null;
  background: string;
  onBackgroundChange: (hex: string) => void;
}

function Section({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ComponentChildren;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div class="insp-section">
      <button class="insp-section-head" onClick={() => setOpen(!open)}>
        <ChevronRight size={12} class={open ? "rot90" : ""} />
        <span>{title}</span>
      </button>
      {open && <div class="insp-section-body">{children}</div>}
    </div>
  );
}

export function InspectorPanel({
  project,
  onShowFrames,
  orientation,
  onOrientationChange,
  stats,
  onExport,
  onRevealExport,
  onSaveCamera,
  invertY,
  onInvertYChange,
  onAutoHorizon,
  canAutoHorizon,
  horizonInfo,
  background,
  onBackgroundChange,
}: Props) {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const slider = (axis: keyof Orientation) => {
    const v = orientation[axis];
    const pct = ((v + 180) / 360) * 100;
    return (
      <div class="slider-block" key={axis}>
        <div class="slider-head">
          <span>Rotation {axis.toUpperCase()}</span>
          <span class="slider-value">{v}°</span>
        </div>
        <input
          type="range"
          min={-180}
          max={180}
          step={0.1}
          value={v}
          style={{
            background: `linear-gradient(to right, var(--accent) ${pct}%, var(--border) ${pct}%)`,
          }}
          onInput={(e) =>
            onOrientationChange({
              ...orientation,
              [axis]: Number((e.target as HTMLInputElement).value),
            })
          }
        />
      </div>
    );
  };

  return (
    <div class="inspector-panel">
      <div class="inspector-head">Inspector</div>

      {project && (
        <Section title="Project">
          <div class="info-rows">
            <div class="info-row">
              <span>Name</span>
              <span>{project.name}</span>
            </div>
            <div class="info-row">
              <span>Size</span>
              <span>{formatBytes(project.size_bytes)}</span>
            </div>
            <div class="info-row">
              <span>Created</span>
              <span>
                {new Date(project.created_at).toLocaleDateString("en-US")}
              </span>
            </div>
            <div class="info-row">
              <span>Video</span>
              <span class="truncate" title={project.source_video ?? ""}>
                {project.source_video
                  ? project.source_video.split("/").pop()
                  : "—"}
              </span>
            </div>
          </div>
          <button
            class="btn block"
            onClick={onShowFrames}
            disabled={project.frame_count === 0}
            title={
              project.frame_count > 0
                ? `Browse the ${project.frame_count} extracted frames in the preview (arrow keys to navigate)`
                : "No frames yet — run phase 1 (frames) first"
            }
          >
            <Images size={13} /> Frames ({project.frame_count})
          </button>
          <button
            class="advanced-toggle"
            onClick={() => setAdvancedOpen(!advancedOpen)}
          >
            <ChevronRight size={11} class={advancedOpen ? "rot90" : ""} />{" "}
            Advanced
          </button>
          {advancedOpen && (
            <div class="advanced-box">
              <div class="break-all">Path: {project.dir}</div>
              <div class="break-all">ID: {project.id}</div>
              {stats && (
                <div>
                  Splats: {stats.splatCount.toLocaleString("en-US")} · FPS:{" "}
                  {stats.fps}
                </div>
              )}
            </div>
          )}
        </Section>
      )}

      <Section title="Orientation">
        {slider("x")}
        {slider("y")}
        {slider("z")}
        <button
          class="btn block"
          onClick={onAutoHorizon}
          disabled={!canAutoHorizon}
          title={
            canAutoHorizon
              ? "Level the splat based on the camera poses from COLMAP"
              : "Available once phase 2 (COLMAP) is done"
          }
        >
          <Compass size={13} /> Auto horizon
        </button>
        {horizonInfo && <span class="form-hint">{horizonInfo}</span>}
      </Section>

      <Section title="View">
        <div class="info-row">
          <span>Background</span>
          <input
            type="color"
            value={background}
            onInput={(e) =>
              onBackgroundChange((e.target as HTMLInputElement).value)
            }
          />
        </div>
        <button
          class="btn block"
          onClick={onSaveCamera}
          title="Save the current camera position as this project's start position"
        >
          <Camera size={13} /> Save start position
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
      </Section>

      <Section title="Export">
        <button class="btn primary block" onClick={onExport}>
          Export .ply…
        </button>
        <button class="btn block" onClick={onRevealExport}>
          Show latest export in Finder
        </button>
      </Section>
    </div>
  );
}
