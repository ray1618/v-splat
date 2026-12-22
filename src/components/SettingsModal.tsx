// Tool-status (preflight), pad-overrides, projectmap

import type { Settings, ToolInfo } from "../types";
import { CircleCheck, CircleX } from "lucide-preact";
import { THEMES, THEME_NAMES, type ThemeName } from "../themes";

interface Props {
  open: boolean;
  tools: ToolInfo[];
  settings: Settings | null;
  theme: ThemeName;
  onThemeChange: (t: ThemeName) => void;
  onClose: () => void;
  onSave: (s: Settings) => void;
}

export function SettingsModal({
  open,
  tools,
  settings,
  theme,
  onThemeChange,
  onClose,
  onSave,
}: Props) {
  if (!open) return null;

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Settings & Preflight</h3>

        <section>
          <h4>Appearance</h4>
          <label>
            Theme:
            <select
              value={theme}
              onChange={(e) =>
                onThemeChange(
                  (e.target as HTMLSelectElement).value as ThemeName,
                )
              }
            >
              {THEME_NAMES.map((t) => (
                <option key={t} value={t}>
                  {THEMES[t].label}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section>
          <h4>Detected tools</h4>
          <table class="tool-table">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Status</th>
                <th>Version</th>
                <th>Path</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((t) => (
                <tr key={t.name} class={t.found ? "ok" : "missing"}>
                  <td>{t.name}</td>
                  <td>
                    {t.found ? (
                      <>
                        <CircleCheck size={13} /> Found
                      </>
                    ) : (
                      <>
                        <CircleX size={13} /> Not found
                      </>
                    )}
                  </td>
                  <td>{t.version ?? "—"}</td>
                  <td class="path-cell">{t.path ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {settings && (
          <section>
            <h4>Projects folder</h4>
            <p class="path-cell">{settings.projects_dir}</p>
          </section>
        )}

        <div class="modal-actions">
          <button class="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
