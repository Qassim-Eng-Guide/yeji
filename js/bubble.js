// A bubble of an answer sheet, with the pencil strokes that show when it is shaded.

import { el } from "./words.js";

const NS = "http://www.w3.org/2000/svg";
export function bubble(sign) {
  const mark = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path");
  mark.setAttribute("viewBox", "0 0 40 40"); mark.setAttribute("aria-hidden", "true"); path.setAttribute("d", "M8 17 25 8M7 24 32 11M9 30 34 17M14 34 33 24M21 36 31 30"); path.setAttribute("pathLength", "100"); mark.append(path);
  return el("span", { className: "bubble" }, sign, mark);
}
