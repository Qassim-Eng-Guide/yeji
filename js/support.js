// «ادعم الأداة»: the ways to give something back. The links are plain links in the page; this passes the tool on to others.

const HOME = "https://mansouer-dev.github.io/yeji/", WORDS = "حط سلايدات مادتك والاختبارات السابقة، ويطلع لك كل سؤال تحت السلايد اللي جا منه.";

/** @param {HTMLElement} box holds the button `[data-pass]`, and a line `[role=status]` for what came of it */
export function support(box) {
  const button = box.querySelector("[data-pass]"), said = box.querySelector("[role=status]");
  button.hidden = false;
  button.onclick = async () => {
    said.textContent = "";
    try {
      if (navigator.maxTouchPoints > 0 && navigator.share) return await navigator.share({ title: "يجي؟", text: WORDS, url: HOME });
      await navigator.clipboard.writeText(`${WORDS}\n${HOME}`); said.textContent = "انسخ الرابط. الصقه في قروب الدفعة.";
    } catch (error) {
      if (error.name === "AbortError") return; // the share sheet was closed
      const link = document.createElement("a"); link.href = HOME; link.dir = "ltr"; link.textContent = HOME; said.replaceChildren("هذا الرابط: ", link);
    }
  };
}
