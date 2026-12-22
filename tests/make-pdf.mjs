// A PDF of plain text pages for the tests. `pad` bytes of noise in every page stand for its pictures.

import { randomBytes } from "node:crypto";

/** @param {string[][]} pages lines of every page, the first one large */
export function makePdf(pages, pad = 0) {
  const parts = [], at = []; let size = 0, next = 4;
  const put = (x) => { const b = Buffer.isBuffer(x) ? x : Buffer.from(x, "latin1"); parts.push(b); size += b.length; }, object = (id, head, data) => { at[id] = size; put(`${id} 0 obj\n${head}`); if (data) { put("\nstream\n"); put(data); put("\nendstream"); } put("\nendobj\n"); return id; };
  const safe = (t) => t.replace(/[\\()]/g, "\\$&"), kids = [];
  put("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n");
  for (const lines of pages) {
    const noise = pad ? object(next++, `<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Length ${pad} >>`, randomBytes(pad)) : 0;
    const text = `BT /F1 30 Tf 40 480 Td (${safe(lines[0])}) Tj /F1 18 Tf ${lines.slice(1).map((l) => `0 -40 Td (${safe(l)}) Tj`).join(" ")} ET`;
    const content = object(next++, `<< /Length ${text.length} >>`, text);
    kids.push(object(next++, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Contents ${content} 0 R /Resources << /Font << /F1 3 0 R >> ${noise ? `/Properties << /N ${noise} 0 R >>` : ""} >> >>`));
  }
  object(1, "<< /Type /Catalog /Pages 2 0 R >>"); object(2, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] >>`); object(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const start = size; put(`xref\n0 ${next}\n0000000000 65535 f \n${Array.from({ length: next - 1 }, (_, i) => `${String(at[i + 1]).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return Buffer.concat(parts);
}
