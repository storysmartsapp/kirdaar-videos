// backend/animated/check.js — the last look before a film may leave: the FINISHED file is listened to from the first
// second to the last, and the writing in it is read. On 27 December 2026 films were found in which the voice said
// "long pause" and the Hindi writing was empty boxes; every earlier check had looked at the parts, never at the whole.
// What is not certain is asked twice, of two different readers. Without an answer the film waits; it is never sent unseen.
const { execFileSync, spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ffmpeg = require('ffmpeg-static'), free = require('./free');
const SPEAKS = { en: 'English', ur: 'Pakistani Urdu (write it in the Urdu alphabet, as in an Urdu newspaper: کچن کے کپ میں کیا تھا؟ Never in Latin or Hindi letters)', ar: 'Arabic', hi: 'Hindi (write it in Devanagari)' };

const letters = t => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '').replace(/ي|ى/g, 'ی').replace(/ك/g, 'ک').replace(/[هۃة]/g, 'ہ').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const grams = t => { const s = letters(t), out = new Set(); for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3)); return out; };
// How much of a is also in b (0 to 1), whatever the order. Very short texts say nothing.
const share = (a, b) => { const g = [...a]; return g.length < 4 ? 1 : g.filter(v => b.has(v)).length / g.length; };

// What is wrong with what was heard? said: the sentences a listener wrote down; lines: what should be said.
function wrongSaid(said, lines, also, lang) {
  const { stray } = require('./makeAnimated'), out = [], all = grams(said.join(' ')), right = grams([...lines, ...also].join(' ')), text = [...lines, ...also].join(' ');
  // The lines whose recordings stand around a wrong sentence. They are recorded again; without them the same film came out four times.
  const near = bad => { const i = said.map((_, k) => k).filter(k => bad.includes(said[k])), round = i.map(k => grams(said.slice(Math.max(0, k - 1), k + 2).join(' '))); return lines.filter(l => round.some(g => grams(l).size && [...grams(l)].filter(v => g.has(v)).length / grams(l).size >= 0.5)); };
  const notes = said.filter(s => stray(s, text)); if (notes.length) out.push({ what: 'notes', near: near(notes), text: `the voice says its own notes: "${notes[0]}"` });
  const lost = lines.filter(l => share(grams(l), all) < 0.4); if (lost.length > Math.max(1, lines.length * 0.06)) out.push({ what: 'lost', near: lost, text: `${lost.length} lines are not heard, such as "${lost[0]}"` });
  // One or two words in Latin letters are a noise written down ("ZOOM"), three are a sentence.
  const foreign = lang === 'en' ? [] : said.filter(s => (s.match(/[a-z]{2,}/gi) || []).filter(w => !text.toLowerCase().includes(w.toLowerCase()) && !/^kirdaar$/i.test(w)).length > 2); if (foreign.length) out.push({ what: 'foreign', near: near(foreign), text: `other words are heard: "${foreign[0]}"` });
  const extra = said.filter(s => letters(s).length >= 14 && share(grams(s), right) < 0.25); if (extra.length) out.push({ what: 'extra', near: near(extra), text: `something is said that is not in the story: "${extra[0]}"` });
  // How often is each text heard, against how often it is written? Groups of three letters are counted, wherever a sentence begins or ends.
  const count = list => { const t = letters(list.join(' ')), n = new Map(); for (let i = 0; i + 3 <= t.length; i++) { const k = t.slice(i, i + 3); n.set(k, (n.get(k) || 0) + 1); } return n; }, heard = count(said), written = count([...lines, ...also]);
  const again = [...lines, ...also].filter(l => { const g = [...grams(l)]; return g.length >= 12 && g.filter(k => (heard.get(k) || 0) > (written.get(k) || 0)).length >= g.length * 0.75; });
  if (again.length) out.push({ what: 'twice', near: again, text: `something is said more than once: "${again[0]}"` });
  const moved = astray(said, lines); if (moved.length) out.push({ what: 'order', near: [...moved, ...near(said.filter(t => moved.some(l => share(grams(l), grams(t)) >= 0.7)))], text: `a line is said in the wrong place: "${moved[0]}"` });
  return out;
}
// Lines that are clearly heard, but not where they belong.
function astray(said, lines) {
  const heard = said.map(grams), at = lines.map(l => { const g = grams(l); if (g.size < 12) return null; const v = heard.map((h, i) => [share(g, h), i]).sort((a, b) => b[0] - a[0]); return v.length && v[0][0] >= 0.7 && !(v[1] && v[1][0] > 0.45) ? { l, i: v[0][1] } : null; }).filter(Boolean);
  // The longest run in the right order; everything outside it stands somewhere else.
  const best = at.map(() => 1), from = at.map(() => -1); let end = -1;
  at.forEach((v, i) => { for (let j = 0; j < i; j++) if (at[j].i <= v.i && best[j] + 1 > best[i]) { best[i] = best[j] + 1; from[i] = j; } if (end < 0 || best[i] > best[end]) end = i; });
  const ok = new Set(); for (let i = end; i >= 0; i = from[i]) ok.add(i); return at.filter((_, i) => !ok.has(i)).map(v => v.l);
}
// What is wrong with the writing? read: [{ n, text, boxes, cut, face }], texts: everything that may stand in the film.
function wrongWritten(read, texts) {
  const right = grams(texts.join(' ')), out = [];
  for (const r of read) {
    if (r.boxes) out.push({ n: r.n, what: 'boxes', text: `picture ${r.n}: empty boxes instead of letters` });
    if (r.cut) out.push({ n: r.n, what: 'cut', text: `picture ${r.n}: writing is cut off at the edge` });
    if (r.face) out.push({ n: r.n, what: 'face', text: `picture ${r.n}: writing covers somebody's eyes` });
    if (letters(r.text).length >= 12 && share(grams(r.text), right) < 0.25) out.push({ n: r.n, what: 'other', text: `picture ${r.n}: the writing cannot be read as the story ("${r.text}")` });
  }
  return out;
}

const lengthOf = file => { const [, h, m, s] = (spawnSync(ffmpeg, ['-i', file], { encoding: 'utf8' }).stderr || '').match(/Duration: (\d+):(\d+):([\d.]+)/) || []; return h * 3600 + m * 60 + +s; };
function soundOf(file) { return execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', '-'], { maxBuffer: 1 << 28 }).toString('base64'); }
// The opening question, moments with subtitles all through the film, the closing card, and the cover.
function writingOf(file, thumb, many) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kirdaar-read-')), long = lengthOf(file), times = [1.9, ...Array.from({ length: many }, (_, i) => 5 + (long - 18) * (i + 0.5) / many), long - 1.6];
  try {
    const one = (args, i) => { const f = path.join(dir, `${i}.jpg`); execFileSync(ffmpeg, ['-v', 'error', '-y', ...args, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),960,540)':-2", '-q:v', '3', f]); return fs.readFileSync(f).toString('base64'); };
    return [...times.map((t, i) => one(['-ss', t.toFixed(2), '-i', file], i)), ...(thumb && fs.existsSync(thumb) ? [one(['-i', thumb], 'c')] : [])];
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const ask = async (models, parts, shape) => JSON.parse((await free.any(models, { contents: [{ parts }], generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: shape } })).text || '');
const str = { type: 'STRING' }, yes = { type: 'BOOLEAN' };
const listen = (models, sound, lang) => ask(models, [{ inlineData: { mimeType: 'audio/mp3', data: sound } }, { text: `Write down everything that is said in this recording, sentence by sentence, from the first second to the last. The story is told in ${SPEAKS[lang]}. Write exactly what you hear, also when it sounds odd, does not belong there or is said in another language (then in the letters of that language). Never leave something out, never correct or complete it. Music and noises are not written down.` }], { type: 'ARRAY', items: str });
const reads = (models, pictures) => ask(models, [{ text: `These are ${pictures.length} pictures out of a cartoon for children, numbered 1 to ${pictures.length} in this order. Look slowly at the writing in each. Answer for each picture:
text: the large writing and the subtitle, letter by letter as they stand there (not the name Kirdaar, not the small writing on a phone). Empty if there is none.
boxes: do empty rectangles or question marks in boxes stand where letters should be?
cut: is a part of a word outside the picture, cut off at its edge?
face: does writing lie across somebody's eyes?` }, ...pictures.map(data => ({ inlineData: { mimeType: 'image/jpeg', data } }))], { type: 'ARRAY', items: { type: 'OBJECT', properties: { n: { type: 'INTEGER' }, text: str, boxes: yes, cut: yes, face: yes }, required: ['n', 'text', 'boxes', 'cut', 'face'] } });

const FIRST = [...free.GENERAL, ...free.WRITERS], SECOND = [...free.WRITERS.slice().reverse(), ...free.GENERAL];
// A listener who writes Urdu, Arabic or Hindi in Latin letters can only tell whether the voice says its notes.
const SCRIPT = { ur: /\p{Script=Arabic}/u, ar: /\p{Script=Arabic}/u, hi: /\p{Script=Devanagari}/u, en: /[a-z]/i }, own = (said, lang) => said.filter(s => SCRIPT[lang].test(s)).length > said.length * 0.6;
const tools = { listen, reads, soundOf, writingOf };
// Throws { heard: true } if the voice is at fault and { unread: true } if the writing is.
async function whole(story, lang, files, t = tools) {
  const M = require('./makeAnimated'), lines = story.lines.map(l => l[lang]), also = [M.INVITE[lang]], card = [...M.CARDS.map(c => c[lang]), 'Kirdaar'];
  for (const kind of ['film', 'short']) {
    // A short tells only the beginning, so what is missing there says nothing.
    const sound = t.soundOf(files[kind]), judge = said => wrongSaid(said, lines, also, lang).filter(f => f.what === 'notes' || own(said, lang) && (kind === 'film' || !['lost', 'order'].includes(f.what)));
    const said = await t.listen(FIRST, sound, lang); let bad = judge(said), again;
    if (!said.length || !bad.some(f => f.what === 'notes') && (bad.length || !own(said, lang))) { again = await t.listen(SECOND, sound, lang); bad = judge(again).filter(f => f.what === 'notes' || !own(said, lang) || bad.some(b => b.what === f.what)); }
    if (!said.length && !(again || []).length) throw Object.assign(new Error('Nobody could listen to the film today'), { daily: true, stop: true });
    if (bad.length) throw Object.assign(new Error(`The finished ${kind} is not right: ${bad.map(f => f.text).join('; ')}`), { heard: true, lines: [...new Set(bad.flatMap(f => f.near || []))] });
    const pictures = t.writingOf(files[kind], kind === 'film' ? files.thumb : null, kind === 'film' ? 8 : 4), texts = [...lines, (story.hook || {})[lang] || '', story.title[lang], ...card];
    const one = await t.reads(FIRST, pictures); if (one.length < pictures.length) throw Object.assign(new Error('The writing could not be read today'), { daily: true, stop: true });
    let faults = wrongWritten(one, texts); if (faults.length) { const two = wrongWritten(await t.reads(SECOND, pictures), texts); faults = faults.filter(f => two.some(q => q.n === f.n && q.what === f.what)); }
    if (faults.length) throw Object.assign(new Error(`The writing in the finished ${kind} is not right: ${faults.map(f => f.text).join('; ')}`), { unread: true });
  }
}
module.exports = { own, whole, wrongSaid, wrongWritten, share, grams, soundOf, writingOf, listen, reads, FIRST, SECOND };
