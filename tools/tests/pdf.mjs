/**
 * A very small PDF writer, enough to build test documents without any package.
 *
 * It writes a valid PDF 1.7 file by hand: catalog, page tree, one Helvetica font,
 * one content stream per page, optional raw RGB image XObjects. No compression,
 * no xref streams, no fonts to embed. pdf.js reads these files like any other
 * text PDF, which is exactly what the page under test uses.
 */

function escText(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/**
 * @param {Array<{lines?: string[], image?: {width?: number, height?: number}}>} pages
 * @returns {Buffer} the PDF bytes
 */
export function makePdf(pages) {
  const bodies = []; // bodies[n - 1] holds object n
  const set = (n, b) => {
    bodies[n - 1] = Buffer.isBuffer(b) ? b : Buffer.from(String(b), "latin1");
  };

  const fontNum = 3;
  let next = 4;
  const pageNums = [];
  const contentNums = [];
  const imageNums = [];
  for (let i = 0; i < pages.length; i++) {
    pageNums.push(next++);
    contentNums.push(next++);
    imageNums.push(pages[i].image ? next++ : 0);
  }

  set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  set(2, `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  set(fontNum, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");

  pages.forEach((page, i) => {
    let content = "";
    if (page.lines && page.lines.length) {
      content += "BT /F1 13 Tf 17 TL 60 780 Td\n";
      for (const line of page.lines) content += `(${escText(line)}) Tj T*\n`;
      content += "ET\n";
    }
    let xobject = "";
    if (page.image) {
      xobject = ` /XObject << /Im0 ${imageNums[i]} 0 R >>`;
      content += "q 400 0 0 400 80 200 cm /Im0 Do Q\n";
    }

    const stream = Buffer.from(content, "latin1");
    set(
      contentNums[i],
      Buffer.concat([
        Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, "latin1"),
        stream,
        Buffer.from("\nendstream", "latin1"),
      ]),
    );
    set(
      pageNums[i],
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
        `/Resources << /Font << /F1 ${fontNum} 0 R >>${xobject} >> ` +
        `/Contents ${contentNums[i]} 0 R >>`,
    );
    if (page.image) {
      const width = page.image.width || 8;
      const height = page.image.height || 8;
      const raw = Buffer.alloc(width * height * 3, 0x80);
      set(
        imageNums[i],
        Buffer.concat([
          Buffer.from(
            `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
              `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${raw.length} >>\nstream\n`,
            "latin1",
          ),
          raw,
          Buffer.from("\nendstream", "latin1"),
        ]),
      );
    }
  });

  const chunks = [Buffer.from("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let offset = chunks[0].length;
  const offsets = [];
  bodies.forEach((body, idx) => {
    offsets[idx] = offset;
    const head = Buffer.from(`${idx + 1} 0 obj\n`, "latin1");
    const tail = Buffer.from("\nendobj\n", "latin1");
    chunks.push(head, body, tail);
    offset += head.length + body.length + tail.length;
  });

  const xrefStart = offset;
  let xref = `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "latin1"));

  return Buffer.concat(chunks);
}

/** A text PDF: one line per string, one page per array. */
export function textPdf(pageLines) {
  return makePdf(pageLines.map((lines) => ({ lines })));
}
