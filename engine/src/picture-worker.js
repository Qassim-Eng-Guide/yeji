// Cleans page pictures away from the page, so that the screen never freezes.
import { prepare, sheet } from "./picture.js";

self.onmessage = ({ data: { id, pixels, width, height, look, paper } }) => {
  const image = { data: new Uint8ClampedArray(pixels), width, height };
  if (look) { const { colour, bare, marks } = sheet(image, look); self.postMessage({ id, colour, bare, marks }, [colour.buffer, ...(bare ? [bare.buffer] : [])]); return; }
  const { file, rules, tilt } = prepare(image, paper);
  self.postMessage({ id, file, rules, tilt }, [file.buffer]);
};
