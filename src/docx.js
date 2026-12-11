// Word (.docx) writer and reader. Word does its own Arabic shaping, so the
// writer only needs correct RTL paragraph and run properties.
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { parseBlocks } from './blocks.js';

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const FONT_CS = 'Arial';

function runProps({ bold, size, color, font }) {
  const half = Math.round((size || 12) * 2);
  return (
    '<w:rPr>' +
    `<w:rFonts w:ascii="${font || FONT_CS}" w:hAnsi="${font || FONT_CS}" w:cs="${font || FONT_CS}"/>` +
    (bold ? '<w:b/><w:bCs/>' : '') +
    (color ? `<w:color w:val="${color}"/>` : '') +
    `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>` +
    '<w:rtl/>' +
    '</w:rPr>'
  );
}

function para(text, o = {}) {
  const {
    bold = false,
    size = 12,
    color = null,
    align = 'both',
    indentRight = 0,
    spaceBefore = 0,
    spaceAfter = 120,
    line = 360,
    font = FONT_CS,
    border = false,
  } = o;
  const pPr =
    '<w:pPr>' +
    '<w:bidi/>' +
    `<w:jc w:val="${align}"/>` +
    `<w:spacing w:before="${spaceBefore}" w:after="${spaceAfter}" w:line="${line}" w:lineRule="auto"/>` +
    (indentRight ? `<w:ind w:right="${indentRight}"/>` : '') +
    (border
      ? '<w:pBdr><w:right w:val="single" w:sz="18" w:space="8" w:color="C7CBD4"/></w:pBdr>'
      : '') +
    '</w:pPr>';
  const pieces = String(text).split('\n');
  const runs = pieces
    .map(
      (piece, i) =>
        (i ? '<w:r><w:br/></w:r>' : '') +
        '<w:r>' +
        runProps({ bold, size, color, font }) +
        `<w:t xml:space="preserve">${esc(piece)}</w:t>` +
        '</w:r>'
    )
    .join('');
  return `<w:p>${pPr}${runs}</w:p>`;
}

function docXml({ title, body }) {
  const parts = [];
  if (title && title.trim()) {
    parts.push(
      para(title.trim(), { bold: true, size: 20, align: 'center', spaceAfter: 240, line: 320 })
    );
  }
  for (const b of parseBlocks(body)) {
    if (b.type === 'gap') { parts.push(para('', { spaceAfter: 60, size: 6 })); continue; }
    if (b.type === 'hr') {
      parts.push(
        '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C7CBD4"/></w:pBdr><w:bidi/><w:spacing w:before="80" w:after="160"/></w:pPr></w:p>'
      );
      continue;
    }
    if (b.type === 'h1') { parts.push(para(b.text, { bold: true, size: 16, spaceBefore: 200, spaceAfter: 120 })); continue; }
    if (b.type === 'h2') { parts.push(para(b.text, { bold: true, size: 13.5, spaceBefore: 160, spaceAfter: 100 })); continue; }
    if (b.type === 'li') { parts.push(para('•  ' + b.text, { indentRight: 300, spaceAfter: 80 })); continue; }
    if (b.type === 'quote') { parts.push(para(b.text, { indentRight: 360, color: '6B7280', border: true, spaceAfter: 120 })); continue; }
    parts.push(para(b.text));
  }
  const sect =
    '<w:sectPr><w:bidi/><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/>' +
    '</w:sectPr>';
  return (
    XML_HEAD +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<w:body>${parts.join('')}${sect}</w:body></w:document>`
  );
}

const STYLES =
  XML_HEAD +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr>' +
  `<w:rFonts w:ascii="${FONT_CS}" w:hAnsi="${FONT_CS}" w:cs="${FONT_CS}"/>` +
  '<w:sz w:val="24"/><w:szCs w:val="24"/><w:rtl/>' +
  '</w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:bidi/><w:jc w:val="both"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
  '<w:pPr><w:bidi/><w:jc w:val="both"/></w:pPr></w:style>' +
  '</w:styles>';

export function buildDocx({ title, body, author = 'Mohamed Maged', appName = 'Zeko Scanner' }) {
  const files = {
    '[Content_Types].xml':
      XML_HEAD +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>',
    '_rels/.rels':
      XML_HEAD +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>',
    'word/_rels/document.xml.rels':
      XML_HEAD +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>',
    'word/document.xml': docXml({ title, body }),
    'word/styles.xml': STYLES,
    'docProps/core.xml':
      XML_HEAD +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${esc(title || 'مستند')}</dc:title><dc:creator>${esc(author)}</dc:creator>` +
      `<cp:lastModifiedBy>${esc(author)}</cp:lastModifiedBy><cp:revision>1</cp:revision>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString()}</dcterms:created>` +
      '</cp:coreProperties>',
    'docProps/app.xml':
      XML_HEAD +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
      `<Application>${esc(appName)}</Application></Properties>`,
  };
  const zipped = {};
  for (const [k, v] of Object.entries(files)) zipped[k] = strToU8(v);
  return zipSync(zipped, { level: 6 });
}

// Read the text out of a .docx file (paragraphs and table cells).
export function readDocx(arrayBuffer) {
  const data = new Uint8Array(arrayBuffer);
  const files = unzipSync(data);
  const xmlBytes = files['word/document.xml'];
  if (!xmlBytes) throw new Error('not-a-docx');
  const xml = strFromU8(xmlBytes);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const out = [];
  const walk = (node, depth) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType !== 1) continue;
      const name = child.localName;
      if (name === 'p') {
        out.push(readParagraph(child, W));
      } else if (name === 'tbl') {
        const rows = [];
        for (const tr of Array.from(child.getElementsByTagNameNS(W, 'tr'))) {
          const cells = [];
          for (const tc of Array.from(tr.getElementsByTagNameNS(W, 'tc'))) {
            cells.push(readParagraph(tc, W, ' '));
          }
          rows.push(cells.join(' | '));
        }
        out.push(rows.join('\n'));
      } else if (name === 'body' || name === 'sdt' || name === 'sdtContent') {
        walk(child, depth + 1);
      }
    }
  };
  walk(doc.documentElement, 0);
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readParagraph(p, W, joiner = '\n') {
  let text = '';
  for (const node of Array.from(p.getElementsByTagNameNS(W, '*'))) {
    if (node.localName === 't') text += node.textContent || '';
    else if (node.localName === 'tab') text += '\t';
    else if (node.localName === 'br' || node.localName === 'cr') text += '\n';
  }
  return text;
}
