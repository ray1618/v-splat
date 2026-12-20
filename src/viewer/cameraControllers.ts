// Orbit + Free-fly (WASD + muis) camera controllers

export type CameraModeName = "orbit" | "fly";

export const CAMERA_MODES: { id: CameraModeName; label: string }[] = [
  { id: "orbit", label: "🌀 Orbit" },
  { id: "fly", label: "✈️ Free-fly (WASD)" },
];

const FLY_KEYS = new Set([
  "w",
  "a",
  "s",
  "d",
  "q",
  "e",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
]);

/**
 * Free-fly controller: WASD/arrows bewegen, Q/E omhoog/omlaag,
 * muisdrag = kijken (yaw/pitch).
 */
export class FreeFlyController {
  yaw = 0;
  pitch = 0;
  /** false = alle input (toetsen/muis) negeren, bv. tijdens de frame-browser. */
  enabled = true;
  invertY = false;
  private keys = new Set<string>();
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  attach(canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      // Nooit onderscheppen in formuliervelden (anders werken w/a/s/d/q/e niet in inputs)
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
      if (!this.enabled) return;
      if (FLY_KEYS.has(k)) {
        this.keys.add(k);
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) =>
      this.keys.delete(e.key.toLowerCase()),
    );
    window.addEventListener("blur", () => this.keys.clear());

    canvas.addEventListener("mousedown", (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener("mouseup", () => (this.dragging = false));
    window.addEventListener("mousemove", (e) => {
      if (!this.dragging || !this.enabled) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw -= dx * 0.005;
      const iy = this.invertY ? -1 : 1;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + iy * dy * 0.005));
    });
  }

  /** Bewegingsdelta in world-space, gegeven dt (s) en speed (units/s). */
  moveDelta(dt: number, speed: number): { x: number; y: number; z: number } {
    const f =
      (this.keys.has("w") || this.keys.has("arrowup") ? 1 : 0) -
      (this.keys.has("s") || this.keys.has("arrowdown") ? 1 : 0);
    const r =
      (this.keys.has("d") || this.keys.has("arrowright") ? 1 : 0) -
      (this.keys.has("a") || this.keys.has("arrowleft") ? 1 : 0);
    const u = (this.keys.has("e") ? 1 : 0) - (this.keys.has("q") ? 1 : 0);

    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);

    // forward = -Z geroteerd door (pitch, yaw):  (-sy*cp, sp, -cy*cp)
    const fx = -sy * cp;
    const fy = sp;
    const fz = -cy * cp;
    // right = +X geroteerd: (cy, 0, -sy)
    const rx = cy;
    const rz = -sy;

    const d = speed * dt;
    return {
      x: (fx * f + rx * r) * d,
      y: fy * f * d + u * d,
      z: (fz * f + rz * r) * d,
    };
  }
}
