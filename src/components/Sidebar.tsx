// Projectenlijst, + Nieuw project, Open losse splat

import { useState } from "preact/hooks";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { Project, Preset } from "../types";
import { PRESET_LABELS } from "../types";

const VIDEO_EXTENSIONS = [
  "mp4",
  "mov",
  "m4v",
  "mkv",
  "avi",
  "webm",
  "mpg",
  "mpeg",
  "m2ts",
  "3gp",
];

interface Props {
  version: string | null;
  projects: Project[];
  selectedId: string | null;
  onSelect: (project: Project) => void;
  onCreate: (
    name: string,
    video: string | null,
    preset: Preset,
  ) => Promise<void>;
  onDelete: (id: string) => void;
  onOpenSplat: () => void;
  createError: string | null;
  onClearError: () => void;
}

export function Sidebar({
  version,
  projects,
  selectedId,
  onSelect,
  onCreate,
  onDelete,
  onOpenSplat,
  createError,
  onClearError,
}: Props) {
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newVideo, setNewVideo] = useState<string | null>(null);
  const [newPreset, setNewPreset] = useState<Preset>("gebalanceerd");
  const [creating, setCreating] = useState(false);

  const handleCreate = async () => {
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      await onCreate(newName.trim(), newVideo, newPreset);
      setNewName("");
      setNewVideo(null);
      setShowNew(false);
    } finally {
      setCreating(false);
    }
  };

  const handlePickVideo = async () => {
    const file = await openDialog({
      multiple: false,
      filters: [{ name: "Video", extensions: VIDEO_EXTENSIONS }],
    });
    if (typeof file === "string") setNewVideo(file);
  };

  return (
    <aside class="sidebar">
      <div class="sidebar-header">
        <h2>
          <img src="/v-splat-logo.png" class="app-logo" alt="V" />
          Splat
        </h2>
        <span
          class="build-stamp"
          title="App-versie en build tijd van de geladen JS"
        >
          v{version ?? "?"} · build {__BUILD_TIME__.slice(11, 19)}
        </span>
      </div>

      <div class="sidebar-actions">
        <button class="btn primary" onClick={() => setShowNew(!showNew)}>
          + Nieuw project
        </button>
        <button class="btn" onClick={onOpenSplat}>
          Open losse splat
        </button>
      </div>

      {showNew && (
        <div class="new-project-form">
          <input
            type="text"
            placeholder="Projectnaam *"
            value={newName}
            onInput={(e) => {
              setNewName((e.target as HTMLInputElement).value);
              onClearError();
            }}
          />
          {!newName.trim() && (
            <span class="form-hint">Vul eerst een projectnaam in</span>
          )}
          {createError && <div class="form-error">⚠ {createError}</div>}
          <button type="button" class="btn" onClick={handlePickVideo}>
            📁 {newVideo ? "Video wijzigen…" : "Kies video…"}
          </button>
          {newVideo && (
            <div class="video-path" title={newVideo}>
              🎬 {newVideo.split("/").pop()}
              <button
                type="button"
                class="btn small danger"
                onClick={() => setNewVideo(null)}
              >
                ✕
              </button>
            </div>
          )}
          <input
            type="text"
            placeholder="…of plak pad naar video (optioneel)"
            value={newVideo ?? ""}
            onInput={(e) =>
              setNewVideo((e.target as HTMLInputElement).value || null)
            }
          />
          <select
            value={newPreset}
            onChange={(e) =>
              setNewPreset((e.target as HTMLSelectElement).value as Preset)
            }
          >
            {Object.entries(PRESET_LABELS).map(([key, label]) => (
              <option value={key}>{label}</option>
            ))}
          </select>
          <button
            class="btn primary"
            onClick={handleCreate}
            disabled={!newName.trim() || creating}
          >
            {creating ? "Aanmaken…" : "Aanmaken"}
          </button>
        </div>
      )}

      <ul class="project-list">
        {projects.map((p) => (
          <li
            key={p.id}
            class={selectedId === p.id ? "selected" : ""}
            onClick={() => onSelect(p)}
          >
            <span class="project-name">{p.name}</span>
            <span class="project-meta">
              {p.preset} · {new Date(p.created_at).toLocaleDateString("nl-NL")}
            </span>
            <button
              class="btn small danger"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(p.id);
              }}
            >
              ✕
            </button>
          </li>
        ))}
        {projects.length === 0 && <li class="empty">Nog geen projecten</li>}
      </ul>
    </aside>
  );
}
