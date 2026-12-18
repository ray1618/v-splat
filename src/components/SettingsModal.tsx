// Tool-status (preflight), pad-overrides, projectmap

import type { Settings, ToolInfo } from "../types";

interface Props {
  open: boolean;
  tools: ToolInfo[];
  settings: Settings | null;
  onClose: () => void;
  onSave: (s: Settings) => void;
}

export function SettingsModal({ open, tools, settings, onClose, onSave }: Props) {
  if (!open) return null;

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Instellingen & Preflight</h3>

        <section>
          <h4>Gedetecteerde tools</h4>
          <table class="tool-table">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Status</th>
                <th>Versie</th>
                <th>Pad</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((t) => (
                <tr key={t.name} class={t.found ? "ok" : "missing"}>
                  <td>{t.name}</td>
                  <td>{t.found ? "✅ Gevonden" : "❌ Niet gevonden"}</td>
                  <td>{t.version ?? "—"}</td>
                  <td class="path-cell">{t.path ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {settings && (
          <section>
            <h4>Projectmap</h4>
            <p class="path-cell">{settings.projects_dir}</p>
          </section>
        )}

        <div class="modal-actions">
          <button class="btn" onClick={onClose}>
            Sluiten
          </button>
        </div>
      </div>
    </div>
  );
}
