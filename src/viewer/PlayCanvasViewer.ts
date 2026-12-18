// PlayCanvas engine init, gsplat loader (.ply/.splat), camera modes, stats

import * as pc from "playcanvas";

export interface ViewerStats {
  splatCount: number;
  fps: number;
}

export class PlayCanvasViewer {
  private app: pc.Application;
  private camera: pc.Entity;
  private splatEntity: pc.Entity | null = null;
  private splatAsset: pc.Asset | null = null;
  private statsCallback?: (stats: ViewerStats) => void;
  private errorCallback?: (message: string) => void;
  private orientation = { x: 0, y: 0, z: 0 };
  private orbitYaw = 0;
  private orbitPitch = -0.3;
  private orbitDist = 5;
  private orbitTarget = new pc.Vec3(0, 0, 0);

  constructor(canvas: HTMLCanvasElement) {
    this.app = new pc.Application(canvas, {
      graphicsDeviceOptions: { antialias: true },
    });
    this.app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    this.app.setCanvasResolution(pc.RESOLUTION_AUTO);

    this.camera = new pc.Entity("camera");
    this.camera.addComponent("camera", {
      clearColor: new pc.Color(0.1, 0.1, 0.12),
      fov: 60,
      nearClip: 0.01,
      farClip: 2000,
    });
    this.camera.setPosition(0, 2, 5);
    this.camera.lookAt(0, 0, 0);
    this.app.root.addChild(this.camera);

    const light = new pc.Entity("light");
    light.addComponent("light", {
      type: "directional",
      color: new pc.Color(1, 1, 1),
      intensity: 1.5,
    });
    light.setEulerAngles(45, 30, 0);
    this.app.root.addChild(light);

    this.app.scene.ambientLight = new pc.Color(0.3, 0.3, 0.35);

    this.initOrbitControls(canvas);

    window.addEventListener("resize", () => this.app.resizeCanvas());

    // FPS tracking via frame counter + interval (performance.now() is onbetrouwbaar in WKWebView)
    let frameCount = 0;
    this.app.on("update", () => {
      frameCount++;
      // Orbit camera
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

    // Stats elke 500ms rapporteren (onafhankelijk van pc event timing)
    const statsInterval = setInterval(() => {
      if (this.statsCallback) {
        const fps = Math.round((frameCount * 1000) / 500);
        frameCount = 0;
        this.statsCallback({ splatCount: this.splatCount(), fps });
      }
    }, 500);
    this.app.on("destroy", () => clearInterval(statsInterval));

    this.app.start();
  }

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
        this.orbitDist = Math.max(0.1, Math.min(200, this.orbitDist * (1 + Math.sign(e.deltaY) * 0.1)));
      },
      { passive: false }
    );
  }

  private splatCount(): number {
    const res = this.splatAsset?.resource as unknown as
      | { numSplats?: number; data?: { numSplats?: number } }
      | undefined;
    return res?.numSplats ?? res?.data?.numSplats ?? 0;
  }

  /**
   * Laad een splat bestand (.ply/.splat/.spz/.sog) via een asset-protocol URL.
   * Bij een bestaand splat wordt deze vervangen — de camera blijft staan.
   */
  async loadSplat(url: string): Promise<number> {
    const ext = url.split("?")[0].split(".").pop()?.toLowerCase() ?? "ply";

    const asset = new pc.Asset(`splat-${Date.now()}`, "gsplat", { url });
    this.app.assets.add(asset);

    try {
      await new Promise<void>((resolve, reject) => {
        asset.on("load", () => resolve());
        asset.on("error", (err: unknown) => reject(new Error(`gsplat load failed (${ext}): ${err}`)));
        this.app.assets.load(asset);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.errorCallback?.(msg);
      throw err;
    }

    // Vervang bestaand splat (zonder camera te resetten)
    if (this.splatEntity) {
      this.app.root.removeChild(this.splatEntity);
      this.splatEntity.destroy();
    }
    if (this.splatAsset) {
      this.app.assets.remove(this.splatAsset);
    }

    const entity = new pc.Entity("splat");
    entity.addComponent("gsplat", {
      asset: asset,
      castShadows: false,
    });
    entity.setEulerAngles(this.orientation.x, this.orientation.y, this.orientation.z);
    this.app.root.addChild(entity);

    this.splatEntity = entity;
    this.splatAsset = asset;

    // Auto-center op eerste load
    this.autoCenter();

    return this.splatCount();
  }

  /** Bereken het middelpunt van de splat en centreer de camera (alleen bij eerste load). */
  private autoCenter() {
    const res = this.splatAsset?.resource as unknown as {
      numSplats?: number;
      aabb?: pc.BoundingBox;
    } | undefined;
    const aabb = res?.aabb;
    if (aabb) {
      const center = aabb.center;
      const half = aabb.halfExtents;
      const size = Math.max(half.x, half.y, half.z) * 2;
      this.orbitTarget.copy(center);
      this.orbitDist = Math.max(0.5, size * 1.5);
    }
  }

  setBackgroundColor(r: number, g: number, b: number) {
    const cam = this.camera.camera;
    if (cam) cam.clearColor = new pc.Color(r, g, b);
  }

  setOrientation(x: number, y: number, z: number) {
    this.orientation = { x, y, z };
    if (this.splatEntity) {
      this.splatEntity.setEulerAngles(x, y, z);
    }
  }

  resetCamera() {
    this.orbitYaw = 0;
    this.orbitPitch = -0.3;
    this.orbitDist = 5;
    this.orbitTarget.set(0, 0, 0);
    this.autoCenter();
  }

  onStats(handler: (stats: ViewerStats) => void) {
    this.statsCallback = handler;
  }

  onError(handler: (message: string) => void) {
    this.errorCallback = handler;
  }

  destroy() {
    this.app.destroy();
  }
}
