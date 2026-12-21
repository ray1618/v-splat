// Thumbnail-URL voor een project: asset-protocol URL van <dir>/thumbnail.jpg, of null zonder thumbnail.

import { convertFileSrc } from "@tauri-apps/api/core";
import type { Project } from "./types";

export function thumbnailUrl(project: Project): string | null {
  if (!project.thumbnail) return null;
  return convertFileSrc(`${project.dir}/${project.thumbnail}`);
}
