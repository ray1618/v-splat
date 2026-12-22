// Help-inhoud als TSX-secties — makkelijk uit te breiden.

import type { JSX } from "preact";
import {
  Camera,
  Compass,
  Expand,
  Images,
  RotateCw,
  Settings,
  X,
} from "lucide-preact";

export interface HelpSection {
  title: string;
  body: JSX.Element;
}

export const HELP_SECTIONS: HelpSection[] = [
  {
    title: "Quick start",
    body: (
      <>
        <p>
          Click <strong>+ New project</strong>, enter a name and choose a video.
          The pipeline starts automatically:
        </p>
        <p>
          <strong>1. Frames</strong> (ffmpeg) → <strong>2. Camera poses</strong>{" "}
          (COLMAP) → <strong>3. Splat training</strong> (Brush)
        </p>
        <p>
          You see live progress in the preview; checkpoints appear while
          training and the final splat loads automatically when done.
        </p>
      </>
    ),
  },
  {
    title: "Presets",
    body: (
      <>
        <ul>
          <li>
            <strong>Fast</strong> (~70 frames, 5k steps) — quick test
          </li>
          <li>
            <strong>Balanced</strong> (~140 frames, 15k steps) — default
          </li>
          <li>
            <strong>Detailed</strong> (~240 frames, 30k steps) — best quality,
            slowest (COLMAP can take a long time on CPU)
          </li>
        </ul>
        <p>
          Change the preset in the pipeline panel — it is saved with the
          project. Use{" "}
          <strong>
            <RotateCw size={13} /> Run all
          </strong>{" "}
          to re-run everything with the current preset (output folders are
          cleared first).
        </p>
      </>
    ),
  },
  {
    title: "3D viewer controls",
    body: (
      <>
        <ul>
          <li>
            <strong>Orbit</strong> (default): drag to rotate, scroll to zoom.
          </li>
          <li>
            <strong>Free-fly</strong>: WASD/arrows to move, Q/E down/up,
            mouse-drag to look.
          </li>
          <li>
            <strong>invert mouse Y</strong> (Inspector): reverses up/down.
          </li>
          <li>
            <strong>F</strong> or <Expand size={13} />: fullscreen.{" "}
            <strong>Esc</strong> exits fullscreen.
          </li>
          <li>
            <strong>
              <Camera size={13} /> Save start position
            </strong>{" "}
            saves the camera; the button then becomes{" "}
            <em>Back to start position</em> (2s animated).
          </li>
          <li>
            Orientation sliders rotate the splat around its own center;{" "}
            <strong>
              <Compass size={13} /> Auto horizon
            </strong>{" "}
            levels it automatically (needs COLMAP done).
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "Frames & export",
    body: (
      <>
        <ul>
          <li>
            <strong>
              <Images size={13} /> Frames (N)
            </strong>{" "}
            (Inspector): browse the extracted frames in the preview — arrow keys
            ←/→ to navigate, thumbnails at the bottom to pick one, Esc/
            <X size={13} /> to go back to 3D.
          </li>
          <li>
            <strong>Export .ply…</strong> copies the latest splat;{" "}
            <em>Show latest export in Finder</em> reveals it in Finder.
          </li>
          <li>
            The <X size={13} /> button deletes a project (after a confirmation
            modal). The source video file is kept.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "Settings & shortcuts",
    body: (
      <>
        <ul>
          <li>
            <strong>⌘,</strong> or <Settings size={13} /> Settings
            (bottom-left): theme (Dark/Light), tool preflight, projects folder.
          </li>
          <li>
            <strong>⌘?</strong> opens this help.
          </li>
          <li>
            Tools missing? Check the preflight table in Settings (ffmpeg,
            colmap, brush must be found).
          </li>
          <li>
            COLMAP too slow? Pick a lower preset (Fast/Balanced) — see Presets
            above.
          </li>
        </ul>
      </>
    ),
  },
];
