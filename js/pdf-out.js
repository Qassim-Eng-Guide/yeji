// Writes a PDF made of pictures. The pictures stay blobs, so a file of hundreds of pages needs little memory.

const bytes = (text) => new TextEncoder().encode(text);
const hex = (text) => `<FEFF${[...text].flatMap((c) => (c.codePointAt(0) > 0xffff ? [c.charCodeAt(0), c.charCodeAt(1)] : [c.charCodeAt(0)])).map((n) => n.toString(16).padStart(4, "0")).join("")}>`;

export class PdfOut {
  constructor(title, author = "") {
    Object.assign(this, { title, author, parts: [], size: 0, at: [], pages: [], next: 4 });
    this.put(bytes("%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n"));
  }
  put(part) { this.parts.push(part); this.size += part.size ?? part.length; }
  object(id, head, data) {
    this.at[id] = this.size;
    this.put(bytes(`${id} 0 obj\n${head}${data ? "\nstream\n" : ""}`));
    if (data) { this.put(data); this.put(bytes("\nendstream")); }
    this.put(bytes("\nendobj\n"));
    return id;
  }
  /** A JPEG picture that pages can show. */
  picture(blob, w, h) { return this.object(this.next++, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${blob.size} >>`, blob); }
  /** A page of pictures, and of frames around them (those without an `id`), each placed from the top left corner, in points. */
  page(width, height, list) {
    const f = (n) => +n.toFixed(2), draw = bytes(list.map((p) => (p.id ? `q ${f(p.w)} 0 0 ${f(p.h)} ${f(p.x)} ${f(height - p.y - p.h)} cm /P${p.id} Do Q` : `q 0.72 0.75 0.8 RG 0.8 w ${f(p.x)} ${f(height - p.y - p.h)} ${f(p.w)} ${f(p.h)} re S Q`)).join("\n"));
    const content = this.object(this.next++, `<< /Length ${draw.length} >>`, draw);
    this.pages.push(this.object(this.next++, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(width)} ${f(height)}] /Resources << /XObject << ${[...new Set(list.map((p) => p.id).filter(Boolean))].map((id) => `/P${id} ${id} 0 R`).join(" ")} >> >> /Contents ${content} 0 R >>`));
  }
  /** @returns {Blob} */
  finish() {
    this.object(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true /Direction /R2L >> >>");
    this.object(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((p) => `${p} 0 R`).join(" ")}] >>`);
    this.object(3, `<< /Title ${hex(this.title)} /Author ${hex(this.author)} /Creator ${hex("يجي؟")} >>`);
    const start = this.size, rows = Array.from({ length: this.next }, (_, i) => (i ? `${String(this.at[i]).padStart(10, "0")} 00000 n \n` : "0000000000 65535 f \n")).join("");
    this.put(bytes(`xref\n0 ${this.next}\n${rows}trailer\n<< /Size ${this.next} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`));
    return new Blob(this.parts, { type: "application/pdf" });
  }
}
