import fs from 'node:fs/promises';

// Match headings together with their MyST labels. Appendix and front-matter
// pages can lack a label on the title, which the reader anchors to its route.
export function splitSections(source, route) {
  const headings = [...source.matchAll(/^(?:\(([^()\s]+)\)=\r?\n)?(#{1,6}) ([^\r\n]+)$/gm)];
  return headings.map((heading, index) => ({
    anchor: heading[1] || (index === 0 ? route : `${route}-section-${index + 1}`),
    level: heading[2].length,
    title: heading[3].trim().replace(/\\([`*_{}\[\]()#+.!$<>-])/g, '$1'),
    body: source.slice(heading.index + heading[0].length, headings[index + 1]?.index).trim(),
  }));
}

export async function readDocuments() {
  const manifest = JSON.parse(await fs.readFile('metadata/reading-manifest.json', 'utf8'));
  const documents = [];
  for (const {code, standard, chapters} of manifest.documents) {
    const pages = [];
    for (const {slug: route, title, path} of chapters) {
      const source = await fs.readFile(path, 'utf8');
      const sections = splitSections(source, route);
      if (!sections.length) throw new Error(`Missing headings in ${path}`);
      pages.push({route, title, sections});
    }
    documents.push({code, standard, pages});
  }
  return documents;
}

// Produce a bounded, plain-text excerpt for questions. Keep table cells and
// math expressions, and identify an image by its technical caption.
export function excerpt(body) {
  return body.replace(/^:{3,}\{div\}\s*\n:class: section-links[^\n]*\n[\s\S]*?^:{3,}[ \t]*$/gm, '')
    .replace(/^```\{image\}[^\n]*\n:alt: ([^\n]*)[\s\S]*?^```$/gm, '$1')
    .replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_, row) => '\n' +
      [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(cell => cell[1].trim()).join(' | ') + '\n')
    .replace(/^(?:[:]{3,}.*|:class:.*|\([\w-]+\)=|```.*)$/gm, '')
    .replace(/<\/(?:p|li|tr)>|<br\s*\/?>/gi, '\n').replace(/<\/(?:td|th)>/gi, ' | ')
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*?)?\s*\/?>/gi, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim().slice(0, 10000);
}
