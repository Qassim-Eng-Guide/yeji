// The first page: a question about a real course, answered on its sheet of slides.

import { $, count } from "./words.js";
import { Sheet } from "./bubbles.js";
import { real } from "./real.js";

const ranked = [...real.asked, ...real.next], note = $("sheet-note"), time = $("time");
const marks = (n) => new Map(ranked.slice(0, n).map((slide, k) => [slide - 1, k < real.asked.length ? 2 : 1]).sort((a, b) => a[0] - b[0]));
const sheet = new Sheet($("sheet"), (i) => { const m = sheet.marks.get(i); return `سلايد ${i + 1}${m === 2 ? ": جا منه سؤال" : m === 1 ? ": ما جا منه شيء، لكنه من الأقرب" : ""}`; }, note);
sheet.set(real.total, new Map());

let answered = false;
function answer(button) {
  const all = [...$("choices").children], right = all.find((b) => "right" in b.dataset), good = button === right;
  answered = true;
  for (const b of all) { b.disabled = true; b.className = b === right ? "on" : b === button ? "wrong" : "off"; }
  $("answer").hidden = false; $("answer").textContent = `${good ? "صحيح. " : button ? "الجواب 65. " : ""}كل الأسئلة جت من 65 سلايد، يعني 15% من المادة. والباقي 362 سلايد ما جا منه ولا سؤال.`;
  note.textContent = "الدوائر المظللة هي السلايدات اللي جت منها الأسئلة.";
  sheet.set(real.total, marks(real.asked.length), true);
}
for (const b of $("choices").children) b.onclick = () => answer(b);

function say(slow = false) {
  const n = +time.value, got = real.curve[Math.min(n, real.curve.length - 1)];
  $("time-say").textContent = n ? `أول ${n} سلايد في ترتيب الأداة فيها جواب ${Math.round((100 * got) / real.hidden)}% من أسئلة ما شافتها.` : "حرّك المؤشر واختر.";
  time.ariaValueText = count(n, "slide");
  if (answered) sheet.set(real.total, marks(n), slow);
}
time.oninput = () => { if (!answered) answer(null); say(); };
say();
