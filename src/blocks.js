// Turn plain text into a small block model shared by the PDF and DOCX writers.
export function parseBlocks(body) {
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      blocks.push({ type: 'gap' });
      continue;
    }
    if (/^\s*(---+|___+|\*\*\*+)\s*$/.test(line)) {
      blocks.push({ type: 'hr' });
      continue;
    }
    let m;
    if ((m = line.match(/^\s*#\s+(.*)$/))) {
      blocks.push({ type: 'h1', text: m[1].trim() });
    } else if ((m = line.match(/^\s*##\s+(.*)$/))) {
      blocks.push({ type: 'h2', text: m[1].trim() });
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
      blocks.push({ type: 'li', text: m[1].trim() });
    } else if ((m = line.match(/^\s*>\s+(.*)$/))) {
      blocks.push({ type: 'quote', text: m[1].trim() });
    } else {
      blocks.push({ type: 'p', text: line.replace(/^\s+/, '') });
    }
  }
  // collapse leading/trailing/repeated gaps
  const out = [];
  for (const b of blocks) {
    if (b.type === 'gap' && (out.length === 0 || out[out.length - 1].type === 'gap')) continue;
    out.push(b);
  }
  while (out.length && out[out.length - 1].type === 'gap') out.pop();
  return out;
}

export function plainText(blocks) {
  return blocks
    .map((b) => (b.type === 'li' ? '- ' + b.text : b.text || ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
