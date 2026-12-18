// Projectenlijst, + Nieuw project, Open losse splat

import { useState } from "preact/hooks";
import type { Project, Preset } from "../types";
import { PRESET_LABELS } from "../types";

interface Props {
  projects: Project[];
  selectedId: string | null;
  onSelect: (project: Project) => void;
  onCreate: (name: string, video: string | null, preset: Preset) => void;
  onDelete: (id: string) => void;
  onOpenSplat: () => void;
}

export function Sidebar({ projects, selectedId, onSelect, onCreate, onDelete, onOpenSplat }: Props) {
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newVideo, setNewVideo] = useState<string | null>(null);
  const [newPreset, setNewPreset] = useState<Preset>("gebalanceerd");

  const handleCreate = () => {
    if (!newName.trim()) return;
    onCreate(newName.trim(), newVideo, newPreset);
    setNewName("");
    setNewVideo(null);
    setShowNew(false);
  };

  return (
    <aside class="sidebar">
      <div class="sidebar-header">
        <h2>Rayscape</h2>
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
            placeholder="Projectnaam"
            value={newName}
            onInput={(e) => setNewName((e.target as HTMLInputElement).value)}
          />
          <input
            type="text"
            placeholder="Pad naar video (optioneel)"
            value={newVideo ?? ""}
            onInput={(e) => setNewVideo((e.target as HTMLInputElement).value || null)}
          />
          <select
            value={newPreset}
            onChange={(e) => setNewPreset((e.target as HTMLSelectElement).value as Preset)}
          >
            {Object.entries(PRESET_LABELS).map(([key, label]) => (
              <option value={key}>{label}</option>
            ))}
          </select>
          <button class="btn primary" onClick={handleCreate}>
            Aanmaken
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
