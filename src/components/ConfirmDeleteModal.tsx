// Bevestigings-modal voor het verwijderen van een project (werkt betrouwbaar in WKWebView,
// in tegenstelling tot window.confirm).

interface Props {
  projectName: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDeleteModal({
  projectName,
  onConfirm,
  onCancel,
}: Props) {
  if (!projectName) return null;

  return (
    <div class="modal-backdrop" onClick={onCancel}>
      <div class="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Delete project?</h3>
        <p>
          Delete <strong>{projectName}</strong> and all its files?
        </p>
        <p class="modal-note">
          This removes the project folder (frames, COLMAP model, exports,
          project.json). The source video file itself is NOT deleted.
        </p>
        <div class="modal-actions">
          <button class="btn danger" onClick={onConfirm}>
            Delete
          </button>
          <button class="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
