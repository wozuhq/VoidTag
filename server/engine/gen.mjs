/* VOIDTAG — handle generators.
   Two modes over the same category table: `random` draws uniformly from the
   letter space, `sequential` walks it by index so a cursor is a single integer
   and resuming after a stop costs nothing.

   Every handle produced here is already valid for Discord: lowercase a-z, 0-9,
   plus the two allowed separators where the category says so. */

import crypto from 'node:crypto';
import { EN, FR } from './dict.mjs';

const DIGITS = '0123456789';
const ALPHA = 'abcdefghijklmnopqrstuvwxyz';
const ALNUM = ALPHA + DIGITS;

/* The dictionaries were written by hand in a text editor, so a few entries
   carry accents or stray capitals. Discord accepts neither. Normalising at
   load keeps the source readable and the wire clean. */
function vocab(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const w = String(raw)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z]/g, '');
    if (w.length < 3 || w.length > 20) continue;
    if (seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

const WORDS_EN = vocab(EN);
const WORDS_FR = vocab(FR);

export const CAT_INFO = {
  '3n': { alphabet: DIGITS, len: 3 },
  '4n': { alphabet: DIGITS, len: 4 },
  '5n': { alphabet: DIGITS, len: 5 },
  '6n': { alphabet: DIGITS, len: 6 },
  '3l': { alphabet: ALPHA, len: 3 },
  '4l': { alphabet: ALPHA, len: 4 },
  '5l': { alphabet: ALPHA, len: 5 },
  '6l': { alphabet: ALPHA, len: 6 },
  '3c': { alphabet: ALNUM, len: 3 },
  '4c': { alphabet: ALNUM, len: 4 },
  '5c': { alphabet: ALNUM, len: 5 },
  '6c': { alphabet: ALNUM, len: 6 },
  semi3n: { alphabet: DIGITS, len: 3, semi: true },
  semi3l: { alphabet: ALPHA, len: 3, semi: true },
  semi3c: { alphabet: ALNUM, len: 3, semi: true },
  semi4n: { alphabet: DIGITS, len: 4, semi: true },
  semi4l: { alphabet: ALPHA, len: 4, semi: true },
  semi4c: { alphabet: ALNUM, len: 4, semi: true },
  repeat: { repeat: true },
  'words-en': { words: WORDS_EN },
  'words-fr': { words: WORDS_FR },
};

export const CATEGORIES = Object.keys(CAT_INFO);

export function isValidCategory(id) {
  return Object.prototype.hasOwnProperty.call(CAT_INFO, id);
}

/* Size of the searchable space, matching the numbers the interface prints:
   semi formats multiply by 2 separators × length positions. */
export function spaceOf(id) {
  const c = CAT_INFO[id];
  if (!c) return 0;
  if (c.words) return c.words.length;
  if (c.repeat) return 26 * 4;                    // a run of one letter, lengths 3..6
  const inner = Math.pow(c.alphabet.length, c.len);
  /* A separator can sit in any of len+1 gaps, and either of two characters. */
  return c.semi ? inner * 2 * (c.len + 1) : inner;
}

/* Base-N encode, most significant digit first, zero padded. */
function encodeBase(n, len, alphabet) {
  const base = alphabet.length;
  let out = '';
  for (let i = 0; i < len; i++) { out = alphabet[n % base] + out; n = Math.floor(n / base); }
  return out;
}

export function handleAt(id, index) {
  const c = CAT_INFO[id];
  if (!c) return null;
  if (c.words) return c.words[index % c.words.length];
  if (c.repeat) {
    const letter = ALPHA[index % 26];
    const count = 3 + Math.floor(index / 26) % 4;
    return letter.repeat(count);
  }
  if (c.semi) {
    const gaps = c.len + 1;
    const per = 2 * gaps;
    const inner = handleAt(id.replace('semi', ''), Math.floor(index / per));
    const variant = index % per;
    const at = variant % gaps;
    const sep = variant < gaps ? '_' : '.';
    return inner.slice(0, at) + sep + inner.slice(at);
  }
  return encodeBase(index, c.len, c.alphabet);
}

const rnd = n => crypto.randomInt(0, n);

export function randomHandle(id) {
  const c = CAT_INFO[id];
  if (!c) return null;
  if (c.words) return c.words[rnd(c.words.length)];
  if (c.repeat) {
    const letter = ALPHA[rnd(26)];
    return letter.repeat(3 + rnd(4));
  }
  if (c.semi) {
    const inner = randomHandle(id.replace('semi', ''));
    const at = rnd(c.len + 1);
    return inner.slice(0, at) + (rnd(2) ? '_' : '.') + inner.slice(at);
  }
  let out = '';
  for (let i = 0; i < c.len; i++) out += c.alphabet[rnd(c.alphabet.length)];
  return out;
}

/* What Discord accepts: 2 to 32 characters, lowercase letters, digits, dot and
   underscore. A single separator may sit anywhere — Discord's own rule is about
   the character set and the length, not the edges — but two in a row are not a
   username, so those are refused here rather than bounced upstream. */
export function isDeliverable(handle) {
  const h = String(handle || '');
  if (h.length < 2 || h.length > 32) return false;
  if (!/^[a-z0-9._]+$/.test(h)) return false;
  if (/[._]{2}/.test(h)) return false;
  return true;
}

export function summary() {
  return {
    categories: CATEGORIES.map(id => ({ id, space: spaceOf(id) })),
    words: { en: WORDS_EN.length, fr: WORDS_FR.length },
  };
}
