// The first page shows what the tool does: a slide, and under it the question that came from it, which can be answered.

import { $, el } from "./words.js";
import { clip, optionsIn, STEM } from "./clip.js";
import { bubble } from "./bubble.js";
import { demo } from "./demo-cut.js";
import { support } from "./support.js";

const names = ["زدني", "اكتفيت", "القهوة باردة", "أضف الهيل"], stem = clip(demo, { only: STEM, bare: true, label: "هز الفنجال عند شرب القهوة السعودية يعني:" });
const options = Array.from({ length: optionsIn(demo) }, (_, k) => el("button", { className: "choice", onclick: () => answer(k) }, bubble(""), clip(demo, { only: k, bare: true, label: names[k], tag: "span" })));
function answer(k) {
  options.forEach((b, i) => { b.disabled = true; b.classList.toggle("on", i === k); b.classList.toggle("right", i === demo.right); b.classList.toggle("wrong", i === k && k !== demo.right); b.querySelector(".clip").reveal(); });
  $("try").classList.add("told"); $("try-say").textContent = k === demo.right ? "صح عليك، والجواب في السلايد." : "لا، شف الجواب في السلايد."; $("try-say").classList.add(k === demo.right ? "good" : "bad");
}
$("try-ask").replaceWith(el("div", { className: "pasted" }, el("div", { className: "sheetlet" }, stem, el("div", { className: "choices two", role: "group", ariaLabel: "الخيارات" }, options))));
support($("support"));
