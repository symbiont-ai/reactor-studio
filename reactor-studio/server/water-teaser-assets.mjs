import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The checkout shares the README's original recording. Packaged classrooms
// carry the same files in public/ so they can run on their own.
const bundled = new URL("../public/media/teaser/", import.meta.url);
const directory = existsSync(bundled) ? bundled : new URL("../../media/teaser/", import.meta.url);
export const teaserAssets = new Map(["mp4", "jpg", "en.vtt"].map(extension => {
  const name = "reactor-studio-teaser." + extension;
  return ["media/teaser/" + name, fileURLToPath(new URL(name, directory))];
}));
