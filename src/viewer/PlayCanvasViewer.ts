// PlayCanvas engine init, gsplat loader, camera modes, stats

import * as pc from "playcanvas";

export interface ViewerStats {
  splatCount: number;
  fps: number;
}

export class PlayCanvasViewer {
  private app: pc.Application;
  private camera: pc.Entity;
  private currentSplat: pc.Entity | null = null;
  private statsCallback?: (stats: ViewerStats) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.app = new pc.Application(canvas, {
      graphicsDeviceOptions: {
        antialias: true,
      },
    });
    this.app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    this.app.setCanvasResolution(pc.RESOLUTION_AUTO);

    // Camera
    this.camera = new pc.Entity("camera");
    this.camera.addComponent("camera", {
      clearColor: new pc.Color(0.1, 0.1, 0.12),
      fov: 60,
      nearClip: 0.01,
      farClip: 1000,
    });
    this.camera.setPosition(0, 2, 5);
    this.camera.lookAt(0, 0, 0);
    this.app.root.addChild(this.camera);

    // Licht
    const light = new pc.Entity("light");
    light.addComponent("light", {
      type: "directional",
      color: new pc.Color(1, 1, 1),
      intensity: 1.5,
      castShadows: false,
    });
    light.setEulerAngles(45, 30, 0);
    this.app.root.addChild(light);

    // Ambient
    this.app.scene.ambientLight = new pc.Color(0.3, 0.3, 0.35);

    // Orbit camera controller (basis)
    this.initOrbitControls(canvas);

    window.addEventListener("resize", () => this.app.resizeCanvas());
    this.app.start();
  }

  private orbitYaw = 0;
  private orbitPitch = -0.3;
  private orbitDist = 5;
  private orbitTarget = new pc.Vec3(0, 0, 0);

  private initOrbitControls(canvas: HTMLCanvasElement) {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener("mousedown", (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener("mouseup", () => (dragging = false));
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.orbitYaw -= dx * 0.005;
      this.orbitPitch = Math.max(-1.5, Math.min(1.5, this.orbitPitch + dy * 0.005));
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.orbitDist = Math.max(0.1, Math.min(100, this.orbitDist * (1 + Math.sign(e.deltaY) * 0.1)));
      },
      { passive: false }
    );

    // Update camera positie elke frame
    this.app.on("update", () => {
      const cy = Math.cos(this.orbitYaw);
      const sy = Math.sin(this.orbitYaw);
      const cp = Math.cos(this.orbitPitch);
      const sp = Math.sin(this.orbitPitch);
      this.camera.setPosition(
        this.orbitTarget.x + this.orbitDist * cp * sy,
        this.orbitTarget.y + this.orbitDist * sp,
        this.orbitTarget.z + this.orbitDist * cp * cy
      );
      this.camera.lookAt(this.orbitTarget);
    });
  }

  /** Laad een .ply/.splat bestand via gsplat (stap 4: volledig implementeren). */
  async loadSplat(_url: string): Promise<void> {
    // TODO stap 4: pc gsplat asset loading
    if (this.currentSplat) {
      this.app.root.removeChild(this.currentSplat);
      this.currentSplat = null;
    }
  }

  setBackgroundColor(r: number, g: number, b: number) {
    const cam = this.camera.camera;
    if (cam) cam.clearColor = new pc.Color(r, g, b);
  }

  setOrientation(x: number, y: number, z: number) {
    if (this.currentSplat) {
      this.currentSplat.setEulerAngles(x, y, z);
    }
  }

  resetCamera() {
    this.orbitYaw = 0;
    this.orbitPitch = -0.3;
    this.orbitDist = 5;
    this.orbitTarget.set(0, 0, 0);
  }

  onStats(handler: (stats: ViewerStats) => void) {
    this.statsCallback = handler;
    let last = performance.now();
    this.app.on("update", () => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (dt > 0 && this.statsCallback) {
        this.statsCallback({ splatCount: 0, fps: Math.round(1000 / dt) });
      }
    });
  }

  destroy() {
    this.app.destroy();
  }
}
