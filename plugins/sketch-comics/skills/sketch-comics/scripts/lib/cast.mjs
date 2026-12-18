// Per-project cast of original characters, kept in a JSON file so characters look the same
// in every comic. The name checks keep the skill from recreating the recurring characters
// of an existing webcomic.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { HAIR, HATS, GLASSES, HELD } from './figure.mjs';

export const CAST_FILE = join('.sketch-comics', 'cast.json');

// Names that identify existing comic characters: rejected outright.
const RESERVED = ['cueball', 'black hat', 'white hat', 'beret guy', 'hairbun', 'knit cap', 'little bobby tables', 'bobby tables', 'randall munroe', 'xkcd',
  'mr linea', 'mr. linea', 'osvaldo cavandoli', 'cavandoli'];
// Common first names that are also existing characters' names: allowed, with a warning.
const CAUTION = ['megan', 'ponytail', 'hairy', 'danish', 'linea', 'la linea'];

const FIELDS = {
  name: 'string', notes: 'string', hair: HAIR, hairColor: 'string', hat: HATS, hatColor: 'string', glasses: GLASSES,
  beard: 'boolean', tie: 'boolean', tieColor: 'string', skirt: 'boolean', skirtColor: 'string',
  height: 'number', color: 'string', holding: HELD, headFill: 'string', itemColor: 'string', line: 'object',
};

export function checkCharacter(id, c) {
  const errors = [], warnings = [];
  for (const [k, v] of Object.entries(c)) {
    const t = FIELDS[k];
    if (!t) { errors.push(`character "${id}": unknown field "${k}" (known: ${Object.keys(FIELDS).join(', ')})`); continue; }
    if (Array.isArray(t) ? !t.includes(v) : typeof v !== t) {
      errors.push(`character "${id}": ${k} must be ${Array.isArray(t) ? `one of ${t.join(', ')}` : `a ${t}`}`);
    }
  }
  if (c.height != null && !(c.height >= 0.4 && c.height <= 1.6)) errors.push(`character "${id}": height must be between 0.4 and 1.6`);
  for (const n of [id, c.name].filter(Boolean)) {
    const key = String(n).trim().toLowerCase();
    if (RESERVED.includes(key)) errors.push(`character "${id}": "${n}" is the name of an existing comic's character; invent an original character`);
    else if (CAUTION.includes(key)) warnings.push(`character "${id}": "${n}" is also an existing comic character's name; make sure the character is your own`);
  }
  return { errors, warnings };
}

export function validateCast(cast) {
  const errors = [], warnings = [];
  if (!cast || typeof cast !== 'object' || typeof cast.characters !== 'object') {
    return { errors: ['cast file must be {"characters": {"<id>": {...}}}'], warnings };
  }
  for (const [id, c] of Object.entries(cast.characters)) {
    const r = checkCharacter(id, c);
    errors.push(...r.errors);
    warnings.push(...r.warnings);
  }
  return { errors, warnings };
}

/** Walks up from `startDir` looking for .sketch-comics/cast.json. */
export function findCastFile(startDir) {
  let dir = resolve(startDir);
  for (;;) {
    const candidate = join(dir, CAST_FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function loadCast(path) {
  let cast;
  try { cast = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new Error(`cast ${path}: ${e.message}`); }
  const { errors, warnings } = validateCast(cast);
  if (errors.length) throw new Error(`cast ${path}:\n  ${errors.join('\n  ')}`);
  return { cast, warnings };
}
