// Help-modal (⌘? of ❓ Help-knop in de sidebar-footer).

import { HELP_SECTIONS } from "../helpContent";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function HelpModal({ open, onClose }: Props) {
  if (!open) return null;

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div class="modal help-modal" onClick={(e) => e.stopPropagation()}>
        <h3>Help</h3>
        {HELP_SECTIONS.map((s) => (
          <section key={s.title}>
            <h4>{s.title}</h4>
            {s.body}
          </section>
        ))}
        <div class="modal-actions">
          <button class="btn" onClick={onClose}>
            Close (Esc)
          </button>
        </div>
      </div>
    </div>
  );
}
