/**
 * A minimal .docx builder, no dependencies: a stored ZIP with the four parts
 * mammoth needs (content types, package rels, document, styles).
 *
 * Blocks are plain objects:
 *   { h1: "text" } / { h2: "text" }   a Heading 1 / Heading 2 paragraph
 *   { p: "text" }                      a body paragraph
 *   { li: ["a", "b"] }                 a bulleted list
 *   { table: [["a", "b"], ["c", "d"]] } a table
 * Arabic text is written as-is; `rtl: true` marks paragraphs right-to-left,
 * the way Word stores an Arabic document.
 */
import { makeZip } from "./zip.mjs";

function escXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function run(text) {
  return `<w:r><w:rPr><w:rtl/></w:rPr><w:t xml:space="preserve">${escXml(text)}</w:t></w:r>`;
}

function para(text, { style, rtl = true } = {}) {
  const pPr = `${style ? `<w:pStyle w:val="${style}"/>` : ""}${rtl ? "<w:bidi/>" : ""}`;
  return `<w:p><w:pPr>${pPr}</w:pPr>${run(text)}</w:p>`;
}

function list(items) {
  return items.map((item) => para(item, { style: "ListParagraph" })).join("");
}

function table(rows) {
  const body = rows
    .map(
      (cells) =>
        `<w:tr>${cells
          .map((cell) => `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${para(cell)}</w:tc>`)
          .join("")}</w:tr>`,
    )
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>${body}</w:tbl>`;
}

/**
 * @param {Array<object>} blocks
 * @param {{rtl?: boolean}} [options]
 * @returns {Buffer} the .docx bytes
 */
export function makeDocx(blocks, options = {}) {
  const rtl = options.rtl !== false;
  const body = blocks
    .map((block) => {
      if (block.h1 != null) return para(block.h1, { style: "Heading1", rtl });
      if (block.h2 != null) return para(block.h2, { style: "Heading2", rtl });
      if (block.p != null) return para(block.p, { rtl });
      if (block.li) return list(block.li);
      if (block.table) return table(block.table);
      throw new Error("unknown docx block: " + JSON.stringify(block));
    })
    .join("");

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>
<w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>
<w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style>
</w:styles>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return makeZip([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rels },
    { name: "word/document.xml", data: document },
    { name: "word/_rels/document.xml.rels", data: documentRels },
    { name: "word/styles.xml", data: styles },
  ]);
}
