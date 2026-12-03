import fs from 'node:fs/promises';
import path from 'node:path';
import {readDocuments, excerpt} from './study_sources.mjs';
import {buildNotes} from './study_notes.mjs';
import {buildGlossary} from './study_terms.mjs';

export async function publishStudy(out) {
  const dir = path.join(out, 'study');
  await fs.mkdir(path.join(dir, 'pages'), {recursive: true});
  await fs.mkdir(path.join(dir, 'uses'), {recursive: true});
  await fs.cp('web/study', dir, {recursive: true});
  await fs.copyFile('web/study_match.mjs', path.join(dir, 'match.js'));
  const save = (file, data) => fs.writeFile(path.join(dir, file), JSON.stringify(data));
  const documents = await readDocuments();
  const notes = buildNotes(documents);
  const {terms, uses} = buildGlossary(documents);
  const locations = new Map();
  for (const {standard, pages} of documents) {
    for (const {route, sections} of pages) {
      for (const {anchor, title} of sections) {
        if (locations.has(anchor)) throw new Error(`Duplicate clause anchor ${anchor}`);
        locations.set(anchor, {route, title, standard});
      }
    }
  }
  for (const {code, standard, pages} of documents) {
    for (const {route, title, sections} of pages) {
      const entries = sections.map(({anchor, title, level, body}) => {
        const note = notes[anchor];
        if (!note?.why || !note.application || !note.evidence) throw new Error(`Missing reading note for ${anchor}`);
        const basis = locations.get(note.evidenceAnchor || anchor);
        if (!basis || (note.evidenceRoute && note.evidenceRoute !== basis.route)) throw new Error(`Unknown evidence for ${anchor}`);
        if (note.evidenceAnchor) note.evidenceTitle = basis.title;
        return {anchor, title, level, note, context: excerpt(body) || note.evidence};
      });
      await save(`pages/${route}.json`, {standard, code, route, title, sections: entries});
    }
  }
  for (const [index, term] of terms.entries()) {
    if (locations.get(term.anchor)?.route !== term.route) throw new Error(`Unknown definition for ${term.label}`);
    const refs = (uses[term.id] || []).map(({route, anchor, count}) => {
      const location = locations.get(anchor);
      if (location?.route !== route) throw new Error(`Unknown reference to ${term.label} in ${route}`);
      return {...location, anchor, count};
    });
    term.usesFile = `uses/${index}.json`;
    term.usesCount = refs.length;
    await save(term.usesFile, refs);
  }
  await save('terms.json', terms);
  console.log(`Published reading notes for ${locations.size} headings in ${documents.length} standards and ${terms.length} glossary entries.`);
}
