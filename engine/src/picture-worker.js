// Cleans page pictures away from the page, so that the screen never freezes.
import { prepare } from "./picture.js";

self.onmessage = ({ data: { id, pixels, width, height } }) => {
  const { file, rules } = prepare({ data: new Uint8ClampedArray(pixels), width, height });
  self.postMessage({ id, file, rules }, [file.buffer]);
};
