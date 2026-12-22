// Frame-browser: grote preview van een geëxtraheerd frame + thumbnail-timeline onderin.
// Pijltjestoetsen ←/→ bladeren (geregistreerd in App), muisklik op thumbnail selecteert.

import { useEffect, useRef } from "preact/hooks";
import { X } from "lucide-preact";
import { api } from "../services/tauri";

interface Props {
  frames: string[];
  index: number;
  onIndexChange: (i: number) => void;
  onClose: () => void;
}

export function FrameBrowser({ frames, index, onIndexChange, onClose }: Props) {
  const stripRef = useRef<HTMLDivElement>(null);
  const current = frames[index];

  // Hou de actieve thumbnail in beeld in de strip
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.children[index] as HTMLElement | undefined;
    el?.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: "smooth",
    });
  }, [index]);

  if (!current) return null;

  const prev = () => onIndexChange((index - 1 + frames.length) % frames.length);
  const next = () => onIndexChange((index + 1) % frames.length);

  return (
    <div class="frame-browser">
      <img
        class="frame-main"
        src={api.assetUrl(current)}
        alt={current.split("/").pop() ?? "frame"}
      />

      <button class="frame-nav prev" onClick={prev} title="Previous frame (←)">
        ‹
      </button>
      <button class="frame-nav next" onClick={next} title="Next frame (→)">
        ›
      </button>
      <button
        class="frame-close"
        onClick={onClose}
        title="Back to 3D view (Esc)"
      >
        <X size={16} />
      </button>

      <div class="frame-counter">
        {index + 1} / {frames.length}
      </div>

      <div class="frame-strip" ref={stripRef}>
        {frames.map((f, i) => (
          <img
            key={f}
            src={api.assetUrl(f)}
            class={i === index ? "thumb active" : "thumb"}
            onClick={() => onIndexChange(i)}
            title={f.split("/").pop() ?? ""}
          />
        ))}
      </div>
    </div>
  );
}
