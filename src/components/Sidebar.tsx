// Projectenlijst, + Nieuw project, Open losse splat

import { useState } from "preact/hooks";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  Copy,
  EllipsisVertical,
  Film,
  FolderOpen,
  Pencil,
  Settings,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-preact";
import type { Project, Preset } from "../types";
import { PRESET_LABELS } from "../types";
import { formatBytes } from "../format";
import { thumbnailUrl } from "../thumbnail";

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
  onDeleteRequest: (p: Project) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onOpenSplat: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  createError: string | null;
  onClearError: () => void;
}

export function Sidebar({
  version,
  projects,
  selectedId,
  onSelect,
  onCreate,
  onDeleteRequest,
  onRename,
  onDuplicate,
  onOpenSplat,
  onOpenSettings,
  onOpenHelp,
  createError,
  onClearError,
}: Props) {
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newVideo, setNewVideo] = useState<string | null>(null);
  const [newPreset, setNewPreset] = useState<Preset>("gebalanceerd");
  const [creating, setCreating] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const commitRename = (id: string) => {
    const name = renameValue.trim();
    setRenaming(null);
    if (name) onRename(id, name);
  };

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
          <img src="/v-splat-logo-txt.webp" class="app-logo" alt="V-Splat" />
        </h2>
        <span
          class="build-stamp"
          title="App version and build time of the loaded JS"
        >
          v{version ?? "?"} · build {__BUILD_TIME__.slice(11, 19)}
        </span>
      </div>

      <div class="sidebar-actions">
        <button class="btn primary" onClick={() => setShowNew(!showNew)}>
          + New project
        </button>
        <button class="btn" onClick={onOpenSplat}>
          Open splat file
        </button>
      </div>

      {showNew && (
        <div class="new-project-form">
          <input
            type="text"
            placeholder="Project name *"
            value={newName}
            onInput={(e) => {
              setNewName((e.target as HTMLInputElement).value);
              onClearError();
            }}
          />
          {!newName.trim() && (
            <span class="form-hint">Enter a project name first</span>
          )}
          {createError && (
            <div class="form-error">
              <TriangleAlert size={13} /> {createError}
            </div>
          )}
          <button type="button" class="btn" onClick={handlePickVideo}>
            <FolderOpen size={14} />{" "}
            {newVideo ? "Change video…" : "Choose video…"}
          </button>
          {newVideo && (
            <div class="video-path" title={newVideo}>
              <Film size={13} /> {newVideo.split("/").pop()}
              <button
                type="button"
                class="btn small danger"
                onClick={() => setNewVideo(null)}
              >
                <X size={12} />
              </button>
            </div>
          )}
          <input
            type="text"
            placeholder="…or paste video path (optional)"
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
            {creating ? "Creating…" : "Create"}
          </button>
        </div>
      )}

      <ul class="project-list">
        {projects.map((p) => {
          const thumb = thumbnailUrl(p);
          return (
            <li
              key={p.id}
              class={selectedId === p.id ? "selected" : ""}
              onClick={() => onSelect(p)}
            >
              {thumb ? (
                <img class="project-thumb" src={thumb} alt="" loading="lazy" />
              ) : (
                <span
                  class="project-thumb placeholder"
                  title="No thumbnail yet"
                >
                  <Film size={18} />
                </span>
              )}
              <div class="project-text">
                {renaming === p.id ? (
                  <input
                    class="rename-input"
                    value={renameValue}
                    autoFocus
                    onInput={(e) =>
                      setRenameValue((e.target as HTMLInputElement).value)
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename(p.id);
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => commitRename(p.id)}
                  />
                ) : (
                  <span class="project-name">{p.name}</span>
                )}
                <span class="project-meta">
                  {PRESET_LABELS[p.preset].split(" ")[0]} ·{" "}
                  {new Date(p.created_at).toLocaleDateString("en-US")} ·{" "}
                  {formatBytes(p.size_bytes)}
                </span>
              </div>
              <div class="menu-anchor">
                <button
                  class="btn small menu-btn"
                  title="Project options"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuFor(menuFor === p.id ? null : p.id);
                  }}
                >
                  <EllipsisVertical size={14} />
                </button>
                {menuFor === p.id && (
                  <div
                    class="project-menu"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      class="menu-item"
                      onClick={() => {
                        setMenuFor(null);
                        setRenaming(p.id);
                        setRenameValue(p.name);
                      }}
                    >
                      <Pencil size={13} /> Rename
                    </button>
                    <button
                      class="menu-item"
                      onClick={() => {
                        setMenuFor(null);
                        onDuplicate(p.id);
                      }}
                    >
                      <Copy size={13} /> Duplicate
                    </button>
                    <button
                      class="menu-item danger"
                      onClick={() => {
                        setMenuFor(null);
                        onDeleteRequest(p);
                      }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
        {projects.length === 0 && <li class="empty">No projects yet</li>}
      </ul>
      {menuFor && (
        <div class="menu-backdrop" onClick={() => setMenuFor(null)} />
      )}

      <div class="sidebar-footer">
        <button
          class="btn icon-btn"
          onClick={onOpenSettings}
          title="Settings (⌘,)"
        >
          <Settings size={20} />
        </button>
        <button class="btn icon-btn" onClick={onOpenHelp} title="Help (⌘?)">
          ?
        </button>
      </div>
    </aside>
  );
}
