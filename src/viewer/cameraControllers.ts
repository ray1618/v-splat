// Orbit + Free-fly (WASD) camera controllers — basis implementatie, stap 4 uitbreiden

export interface CameraMode {
  name: string;
}

export const CAMERA_MODES: CameraMode[] = [
  { name: "Orbit" },
  { name: "Free-fly (WASD)" },
];
