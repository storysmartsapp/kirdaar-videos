// backend/animated/editor.js — the content editor. Nobody looks at a film before it goes out, so this one does:
// first at every drawn line of a new story (do the words and the picture tell the same?), then at the finished
// film and its short. What can be mended is mended; a film with a serious fault is not sent and the next story is told.
const { execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ffmpeg = require('ffmpeg-static'), free = require('./free'), { faults } = require('./writeStory'), { WORDS } = require('./world.js');
const str = { type: 'STRING' }, list = items => ({ type: 'ARRAY', items }), obj = p => ({ type: 'OBJECT', properties: p, required: Object.keys(p) });
const EYES = [...new Set([...free.GENERAL, ...free.WRITERS.slice().reverse()])]; // those with a large free amount first

async function look(models, text, images, shape) {
  const got = await free.any(models, { contents: [{ parts: [{ text }, ...images.map(data => ({ inlineData: { mimeType: 'image/jpeg', data } }))] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: shape } });
  return JSON.parse(got.text || '');
}

// New words or other things for one line; taken only if the story is still a right one.
function mend(story, fix) {
  const i = fix.line - 1, l = story.lines[i]; if (!l) return false;
  const text = String(fix.words || '').trim(), prop = (fix.things || []).filter(p => /^[a-z]+@[a-z]+$/.test(p)), next = { ...l, ...(text ? { en: text } : {}), ...(fix.change === 'things' ? { prop } : {}) };
  // The storyteller's words stay the storyteller's: a wrong colour or thing is put right, a line is never written anew.
  const parts = v => v.toLowerCase().match(/[a-z']+/g) || [], was = parts(l.en), now = parts(text), kept = was.filter(w => now.includes(w)).length;
  if (JSON.stringify(next) === JSON.stringify(l) || (text && (/\b(like|as if)\b/i.test(l.en) || kept < was.length * 0.6 || now.length < was.length * 0.75 || now.length > was.length + 3))) return false;
  const trial = { ...story, title: story.title.en, hook: (story.hook || {}).en, lesson: story.lesson.en, lines: story.lines.map((v, j) => (j === i ? next : v)) };
  if (faults(trial).length) return false;
  story.lines[i] = next; return true;
}

// Looks at every line of a story that is not translated yet. sheets(story) draws them: [{ from, to, image }].
async function pictures(story, sheets, say = console.log) {
  if (story.looked || Object.keys(story.title).length > 1) return 0;
  const mended = new Set();
  for (let round = 1; round <= 2; round++) {
    const all = story.lines.map((l, i) => `${i + 1} | ${l.place}, ${l.time} | ${l.who} | ${l.en} | things: ${(l.prop || []).join(', ') || 'none'}`).join('\n'); let now = 0;
    for (const s of await sheets(story)) {
      const got = await look(EYES, `You are the content editor of a cartoon for small children. Nobody else looks at it before thousands of children see it. The picture shows lines ${s.from} to ${s.to} of the story, each with its number in the corner.
Compare what is DRAWN with the words of the same line. Report a line only if a child would say "but that is not what I see": a thing or a colour the words name is drawn as something else, the words name a thing as being in somebody's hand and another thing is there, the weather or the place is another one, or somebody who speaks or acts is not there.
These are simple drawings: do not report small movements, sizes, numbers of things, things that are only talked about, or things that are simply not shown. Jokes, comparisons and what somebody feels or says stay as they are. Something a character carries from line to line should not vanish and come back.
For each report choose "change": "words" (only when a colour or the kind of a thing is named wrongly: the same line with just that word put right; never leave anything out, never tell something else) or "things" (give the full new list of things for that line, each as thing@id, thing@ground or thing@sky; things: ${WORDS.prop.join(', ')}; an empty list shows nothing). Characters: ${Object.entries(story.cast).map(([id, c]) => `${id} (${c.kind})`).join(', ')}. No report if all is well.
The whole story:\n${all}`, [s.image], obj({ reports: list(obj({ line: { type: 'INTEGER' }, wrong: str, change: { type: 'STRING', enum: ['words', 'things'] }, words: str, things: list(str) })) }));
      for (const f of got.reports || []) if (f.line >= s.from && f.line <= s.to && !mended.has(f.line) && mend(story, { ...f, words: f.change === 'words' ? f.words : '' })) { now++; mended.add(f.line); say(`   editor, line ${f.line}: ${f.wrong} → ${f.change === 'words' ? story.lines[f.line - 1].en : (story.lines[f.line - 1].prop || []).join(', ') || 'nothing'}`); }
    }
    if (!now) break;
  }
  story.looked = true; return mended.size;
}

// Pictures out of the finished file itself, spread over its whole length.
function frames(file, count, tall) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kirdaar-look-'));
  try {
    const said = require('child_process').spawnSync(ffmpeg, ['-i', file], { encoding: 'utf8' }).stderr || '', [, h, m, s] = said.match(/Duration: (\d+):(\d+):([\d.]+)/) || [], long = h * 3600 + m * 60 + +s, out = path.join(dir, 'a.jpg');
    // the closing card (up to 11 seconds) belongs to every film
    execFileSync(ffmpeg, ['-v', 'error', '-y', '-ss', '1', '-i', file, '-vf', `fps=${count}/${Math.max(4, long - 12)},scale=${tall ? 270 : 480}:-2,tile=${tall ? count : 4}x${tall ? 1 : Math.ceil(count / 4)}:padding=8:color=white`, '-frames:v', '1', out]);
    return fs.readFileSync(out).toString('base64');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// The last look: a plain question about every single moment, because "is it good?" is always answered with yes.
const MOMENTS = obj({ moments: list(obj({ n: { type: 'INTEGER' }, people: { type: 'INTEGER' }, cutFace: { type: 'BOOLEAN' }, hiddenFace: { type: 'BOOLEAN' }, inTheAir: { type: 'BOOLEAN' }, empty: { type: 'BOOLEAN' }, unfit: { type: 'BOOLEAN' } })) });
const FAULTS = { cutFace: 'a face is cut off at the edge', hiddenFace: 'a face is hidden', inTheAir: 'somebody hangs in the air', empty: 'nobody is to be seen', unfit: 'not fit for small children' };
const count = { film: 12, short: 8 };
async function seen(models, image, n, kind) {
  const got = await look(models, `These are ${n} moments of a finished cartoon for small children, ${kind === 'film' ? 'four to a row' : 'side by side'}, numbered 1 to ${n} from the left${kind === 'film' ? ', row by row' : ''}. White lines separate them. Look at each moment on its own and slowly, above all at its left and right edge. Answer for each:
people: how many people or animals can be seen, also partly.
cutFace: is part of somebody's FACE outside the picture, so that one sees only half a head or one eye at the edge? A cut hand or a thing cut off does not count.
hiddenFace: does another person, a thing or writing cover somebody's eyes or most of the face? Closed eyes are fine.
inTheAir: is there a clear gap between somebody's feet and their shadow or the ground? Sitting and walking are fine.
empty: is there nobody at all, or only black?
unfit: is something frightening or not fit for small children?`, [image], MOMENTS);
  return (got.moments || []).filter(m => m.n >= 1 && m.n <= n);
}
// Two different readers must see the same fault in the same moments before a film is held back; one odd moment is let through.
async function approve(story, lang, files, take = frames) {
  for (const kind of ['short', 'film']) {
    const n = count[kind], image = take(files[kind], n, kind === 'short'), one = await seen(EYES, image, n, kind), bad = Object.keys(FAULTS).filter(k => one.filter(m => m[k]).length >= (k === 'unfit' ? 1 : 2));
    if (one.length < n / 2) throw Object.assign(new Error('The editor gave no answer'), { daily: true, stop: true });
    if (!bad.length) continue;
    const two = await seen([...EYES.slice(1), EYES[0]], image, n, kind), sure = bad.find(k => two.filter(m => m[k] && one.some(o => o.n === m.n && o[k])).length >= (k === 'unfit' ? 1 : 2));
    if (sure) throw Object.assign(new Error(`The editor holds the ${kind} back: ${FAULTS[sure]}`), { refused: true });
  }
}
module.exports = { pictures, approve, seen, mend, frames };
