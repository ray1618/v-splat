// PlayCanvas engine init, gsplat loader (.ply/.splat), camera modes (orbit/fly), stats

import * as pc from "playcanvas";
import { FreeFlyController, type CameraModeName } from "./cameraControllers";
import type { CameraState } from "../types";
import {
  DEFAULT_CAMERA_ANIM_DURATION,
  sampleCameraAnimation,
  startCameraAnimation,
  type CameraAnimation,
  type CameraPose,
} from "./cameraAnimation";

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

  private cameraMode: CameraModeName = "orbit";
  private fly = new FreeFlyController();
  private flySpeed = 3;
  /** true = muis omhoog/omlaag geïnverteerd (geldt voor orbit én fly). */
  private invertY = false;
  /** false = camera-input (muis/toetsen) uit, bv. tijdens de frame-browser. */
  private inputEnabled = true;
  /** true zodra een opgeslagen camera-positie is toegepast (dan niet auto-centeren). */
  private cameraApplied = false;
  /** Lopende "terug naar startpositie"-animatie (null = geen animatie). */
  private cameraAnim: CameraAnimation | null = null;
  private cameraAnimTarget: CameraState | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.app = new pc.Application(canvas, {
      graphicsDeviceOptions: { antialias: true },
    });
    // FILLMODE_NONE: de canvas Houdt de CSS-grootte (100% van .viewport-wrap).
    // FILLMODE_FILL_WINDOW zet inline width/height = venstergrootte, waardoor de
    // canvas over de InspectorPanel (rechts) heen schuift.
    this.app.setCanvasFillMode(pc.FILLMODE_NONE);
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
    this.fly.attach(canvas);

    // Input breekt een lopende camera-animatie af (camera reageert dan direct weer)
    const interrupt = () => this.cancelCameraAnimation();
    canvas.addEventListener("mousedown", interrupt);
    canvas.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("keydown", interrupt);

    window.addEventListener("resize", () => this.app.resizeCanvas());

    // FPS tracking via frame counter + interval (performance.now() is onbetrouwbaar in WKWebView)
    let frameCount = 0;
    this.app.on("update", (dt: number) => {
      frameCount++;
      if (this.cameraAnim) {
        const { pose, done } = sampleCameraAnimation(this.cameraAnim, dt);
        this.camera.setPosition(
          pose.position[0],
          pose.position[1],
          pose.position[2],
        );
        this.camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
        if (done) {
          const target = this.cameraAnimTarget;
          this.cameraAnim = null;
          this.cameraAnimTarget = null;
          if (target) this.applyCameraState(target);
        }
        return;
      }
      if (this.cameraMode === "orbit") {
        const cy = Math.cos(this.orbitYaw);
        const sy = Math.sin(this.orbitYaw);
        const cp = Math.cos(this.orbitPitch);
        const sp = Math.sin(this.orbitPitch);
        this.camera.setPosition(
          this.orbitTarget.x + this.orbitDist * cp * sy,
          this.orbitTarget.y + this.orbitDist * sp,
          this.orbitTarget.z + this.orbitDist * cp * cy,
        );
        this.camera.lookAt(this.orbitTarget);
      } else {
        // Free-fly: WASD bewegen + muis look
        const delta = this.fly.moveDelta(dt, this.flySpeed);
        this.camera.setPosition(
          this.camera.getPosition().x + delta.x,
          this.camera.getPosition().y + delta.y,
          this.camera.getPosition().z + delta.z,
        );
        const deg = 180 / Math.PI;
        this.camera.setEulerAngles(this.fly.pitch * deg, this.fly.yaw * deg, 0);
      }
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
      if (!this.inputEnabled) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener("mouseup", () => (dragging = false));
    window.addEventListener("mousemove", (e) => {
      if (!dragging || !this.inputEnabled) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.orbitYaw -= dx * 0.005;
      const iy = this.invertY ? -1 : 1;
      this.orbitPitch = Math.max(
        -1.5,
        Math.min(1.5, this.orbitPitch + iy * dy * 0.005),
      );
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.inputEnabled) return;
        e.preventDefault();
        this.orbitDist = Math.max(
          0.1,
          Math.min(200, this.orbitDist * (1 + Math.sign(e.deltaY) * 0.1)),
        );
      },
      { passive: false },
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
        asset.on("error", (err: unknown) =>
          reject(new Error(`gsplat load failed (${ext}): ${err}`)),
        );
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

    // Pivot op het midden van de splat: oriëntatie draait de splat om zijn eigen
    // middelpunt (niet om 0,0,0), zodat het orbit-focuspunt op het object blijft.
    const aabb = (
      asset.resource as unknown as { aabb?: pc.BoundingBox } | undefined
    )?.aabb;
    const center = aabb ? aabb.center.clone() : new pc.Vec3();
    const pivot = new pc.Entity("splat-pivot");
    pivot.setPosition(center);
    entity.setLocalPosition(-center.x, -center.y, -center.z);
    pivot.addChild(entity);
    pivot.setEulerAngles(
      this.orientation.x,
      this.orientation.y,
      this.orientation.z,
    );
    this.app.root.addChild(pivot);

    this.splatEntity = pivot;
    this.splatAsset = asset;

    // Auto-center alleen als er geen opgeslagen camera-positie is toegepast
    if (!this.cameraApplied) this.autoCenter();

    return this.splatCount();
  }

  /** Verwijder het huidige splat uit de viewer (leeg preview). */
  clearSplat() {
    if (this.splatEntity) {
      this.app.root.removeChild(this.splatEntity);
      this.splatEntity.destroy();
      this.splatEntity = null;
    }
    if (this.splatAsset) {
      this.app.assets.remove(this.splatAsset);
      this.splatAsset = null;
    }
  }

  /** Bereken het middelpunt van de splat en centreer de camera (alleen bij eerste load). */
  private autoCenter() {
    const res = this.splatAsset?.resource as unknown as
      | {
          numSplats?: number;
          aabb?: pc.BoundingBox;
        }
      | undefined;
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
    // splatEntity is de pivot op het midden van de splat → draait om zijn eigen middelpunt;
    // de camera blijft volledig los van de oriëntatie.
    if (this.splatEntity) {
      this.splatEntity.setEulerAngles(x, y, z);
    }
  }

  getCameraMode(): CameraModeName {
    return this.cameraMode;
  }

  /** Inverteer muis-omhoog/omlaag (voor zowel orbit als free-fly). */
  setInvertY(v: boolean) {
    this.invertY = v;
    this.fly.invertY = v;
  }

  /** Zet alle camera-input (orbit/fly) aan of uit (frame-browser gebruikt de pijltjestoetsen). */
  setInputEnabled(v: boolean) {
    this.inputEnabled = v;
    this.fly.enabled = v;
  }

  /** Wissel tussen orbit en free-fly; camera-positie/richting wordt meegenomen. */
  setCameraMode(mode: CameraModeName) {
    if (mode === this.cameraMode) return;
    const fwd = this.camera.forward.clone();
    const pos = this.camera.getPosition();

    if (mode === "fly") {
      this.fly.yaw = Math.atan2(-fwd.x, -fwd.z);
      this.fly.pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)));
    } else {
      const dx = pos.x - this.orbitTarget.x;
      const dy = pos.y - this.orbitTarget.y;
      const dz = pos.z - this.orbitTarget.z;
      this.orbitDist = Math.max(0.1, Math.sqrt(dx * dx + dy * dy + dz * dz));
      this.orbitYaw = Math.atan2(dx, dz);
      this.orbitPitch = Math.asin(
        Math.max(-1, Math.min(1, dy / this.orbitDist)),
      );
    }
    this.cameraMode = mode;
  }

  /**
   * Animeer de camera in `duration` seconden (ease-in-out) naar een opgeslagen
   * startpositie. Input (klik/drag/toets) breekt de animatie af.
   */
  animateToCameraState(
    cs: CameraState,
    duration: number = DEFAULT_CAMERA_ANIM_DURATION,
  ) {
    const from: CameraPose = {
      position: [...this.getCameraState().position],
      target: [...this.getCameraState().target],
    };
    const to: CameraPose = {
      position: [...cs.position],
      target: [...cs.target],
    };
    this.cameraAnim = startCameraAnimation(from, to, duration);
    this.cameraAnimTarget = cs;
  }

  /** Stop een lopende camera-animatie en sync de besturing met de huidige camera. */
  cancelCameraAnimation() {
    if (!this.cameraAnim) return;
    this.cameraAnim = null;
    this.cameraAnimTarget = null;
    this.syncControlsFromCamera();
  }

  /** Herbereken orbit/fly-state uit de huidige camera-positie/richting (na interrupt). */
  private syncControlsFromCamera() {
    const pos = this.camera.getPosition();
    const fwd = this.camera.forward;
    const clampY = Math.max(-1, Math.min(1, fwd.y));
    if (this.cameraMode === "orbit") {
      this.orbitTarget.copy(pos).add(fwd.clone().mulScalar(this.orbitDist));
      this.orbitYaw = Math.atan2(-fwd.x, -fwd.z);
      this.orbitPitch = Math.asin(clampY);
    } else {
      this.fly.yaw = Math.atan2(-fwd.x, -fwd.z);
      this.fly.pitch = Math.asin(clampY);
    }
  }

  resetCamera(saved?: CameraState | null) {
    if (saved) {
      this.applyCameraState(saved);
      return;
    }
    this.cameraApplied = false;
    this.orbitYaw = 0;
    this.orbitPitch = -0.3;
    this.orbitDist = 5;
    this.orbitTarget.set(0, 0, 0);
    this.fly.yaw = 0;
    this.fly.pitch = -0.3;
    this.autoCenter();
  }

  /** Huidige camera-positie + modus als CameraState (om op te slaan als startpositie). */
  getCameraState(): CameraState {
    const pos = this.camera.getPosition();
    let target: pc.Vec3;
    if (this.cameraMode === "orbit") {
      target = this.orbitTarget;
    } else {
      // fly: neem een punt 5m vóór de camera als "kijk-doel"
      target = pos.clone().add(this.camera.forward.clone().mulScalar(5));
    }
    return {
      mode: this.cameraMode,
      position: [pos.x, pos.y, pos.z],
      target: [target.x, target.y, target.z],
    };
  }

  /** Herstel een opgeslagen camera-startpositie. */
  applyCameraState(cs: CameraState) {
    const pos = new pc.Vec3(cs.position[0], cs.position[1], cs.position[2]);
    const target = new pc.Vec3(cs.target[0], cs.target[1], cs.target[2]);
    this.cameraApplied = true;
    if (cs.mode === "fly") {
      this.cameraMode = "fly";
      this.camera.setPosition(pos);
      const fwd = target.clone().sub(pos);
      if (fwd.lengthSq() > 1e-8) {
        fwd.normalize();
        this.fly.yaw = Math.atan2(-fwd.x, -fwd.z);
        this.fly.pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)));
      }
    } else {
      this.cameraMode = "orbit";
      this.orbitTarget.copy(target);
      const dx = pos.x - target.x;
      const dy = pos.y - target.y;
      const dz = pos.z - target.z;
      this.orbitDist = Math.max(0.1, Math.sqrt(dx * dx + dy * dy + dz * dz));
      this.orbitYaw = Math.atan2(dx, dz);
      this.orbitPitch = Math.asin(
        Math.max(-1, Math.min(1, dy / this.orbitDist)),
      );
      // fly-state synchroon houden voor als de gebruiker wisselt
      this.fly.yaw = this.orbitYaw;
      this.fly.pitch = this.orbitPitch;
    }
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
