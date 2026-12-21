// Titel van de reset-camera-knop in de viewport (hover-title).

export function resetCameraTitle(hasSavedCamera: boolean): string {
  return hasSavedCamera
    ? "Back to saved start position"
    : "Reset camera to default view";
}
