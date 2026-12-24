// backend/animated/writeStory.js — asks Gemini for a new story, told line by line so that
// world.js can act it out. A story that uses anything the stage cannot draw is sent back; it is
// never filmed. Its other languages are added later, each on the day it is filmed (makeDaily.js).
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
const { WORDS } = require('./world.js');
const free = require('./free');

const LANGS = { ur: 'Urdu (as spoken in Pakistan, in Urdu script)', ar: 'simple Modern Standard Arabic', hi: 'Hindi (in Devanagari)' };
// Things small children live through every week. No topic asks for religious rulings.
const TOPICS = ['sharing something small', 'telling the truth after breaking something', 'a first day at school', 'being scared of the dark', 'waiting for your turn', 'losing a game kindly', 'saying sorry to a friend', 'helping a grandparent', 'trying again after falling', 'being kind to an animal', 'a new baby in the house', 'missing someone who is far away', 'keeping a promise', 'being the new child', 'planting and waiting', 'cleaning up together', 'feeling jealous', 'feeling angry and calming down', 'getting lost and asking the right person for help', 'crossing the road safely', 'washing hands', 'tasting a new food', 'sleeping without a screen', 'finding money that is not yours', 'speaking up when someone is teased', 'a rainy day with nothing to do', 'learning to read', 'counting while shopping', 'where the moon goes', 'why leaves fall', 'how bread is made', 'thanking someone nobody thanks', 'a visit to the doctor', 'making a gift by hand', 'taking care of a library book', 'saving water'];

// Our own story, shown to the writer as the standard to reach.
const loose = s => ({ title: s.title.en || s.title, lesson: s.lesson.en || s.lesson, cast: Object.entries(s.cast).map(([id, c]) => ({ id, ...c })),
  lines: s.lines.map((l, i) => ({ n: i + 1, place: l.place, time: l.time, who: l.who, on: Object.entries(l.on).map(([id, v]) => ({ id, action: v.split(' ')[0], feeling: v.split(' ')[1] })), prop: (l.prop || []).map(p => ({ thing: p.split('@')[0], at: p.split('@')[1] })), en: l.en })) });
const strict = s => ({ title: s.title, lesson: s.lesson, cast: Object.fromEntries(s.cast.map(({ id, kind, top }) => [id, { kind, ...(/^#[0-9a-f]{6}$/i.test(top) ? { top } : {}) }])),
  lines: s.lines.map(l => ({ place: l.place, time: l.time, who: l.who, on: Object.fromEntries(l.on.map(o => [o.id, `${o.action} ${o.feeling}`])), prop: (l.prop || []).filter(p => l.on.some(o => o.id === p.at) || p.at === 'ground' || p.at === 'sky').slice(0, 2).map(p => `${p.thing}@${p.at}`), en: l.en })) });
const str = { type: 'STRING' }, one = v => ({ type: 'STRING', enum: v }), list = (items) => ({ type: 'ARRAY', items }), obj = (properties, optional = []) => ({ type: 'OBJECT', properties, required: Object.keys(properties).filter(k => !optional.includes(k)), propertyOrdering: Object.keys(properties) });
const SHAPE = obj({ title: str, lesson: str, cast: list(obj({ id: str, kind: one(WORDS.kind), top: str }, ['top'])), lines: list(obj({ n: { type: 'INTEGER' }, place: one(WORDS.place), time: one(WORDS.time), who: str, on: list(obj({ id: str, action: one(WORDS.act), feeling: one(WORDS.mood) })), prop: list(obj({ thing: one(WORDS.prop), at: str })), en: str })) });
const SAMPLE = JSON.stringify(loose(require('./stories/little-umbrella.json')));

// A different child leads every time, so that no two films feel like the same one.
const LEADS = ['Amina, a girl', 'Yusuf, a boy', 'Hana, a girl', 'Bilal, a boy', 'Noor, a girl', 'Ibrahim, a boy', 'Zoya, a girl', 'Adam, a boy', 'Layla, a girl', 'Hamza, a boy', 'Mariam, a girl', 'Ayaan, a boy', 'Sana, a girl', 'Idris, a boy', 'Huda, a girl', 'Rayan, a boy', 'Iman, a girl', 'Tariq, a boy', 'Dua, a girl'];
const TOPS = ['#E8622B', '#1FA39A', '#D94F70', '#3E6FA8', '#8E5BB5', '#3FA66B', '#E0A020', '#C4574A', '#4C7DD0'];
const PROMPT = (topic, seen, turn = 0) => `You write short animated films for children aged 3 to 8 on the channel Kirdaar.
Write one new story about: ${topic}.

How to write it:
- The child who leads it is ${LEADS[turn % LEADS.length]}, dressed in ${TOPS[turn % TOPS.length]}. Everyone else has another name and colour.
- Exactly 46 lines, numbered n = 1 to 46: the wish (1-10), a first try that goes wrong (11-22), a second try that makes it worse or funnier (23-32), their own idea (33-41), a warm calm ending for bedtime (42-46). The first line is an event or a question that makes a child want to know what happens next. No "once upon a time".
- One child wants one clear thing, something small goes wrong, they try and fail once, then find their own way. Adults help but do not solve it.
- Every line follows from the one before. When the place changes, the line before or the first line there says why they go. Nothing said later may contradict something said earlier.
- Show it, never preach. The lesson is not said by the narrator. One gentle joke. End with one question to the child who is watching.
- At most three characters speak, besides the narrator. Others may be seen, but say nothing.
- A computer voice speaks the lines: at most one sound word (beep, quack) in a line, always next to real words, and in no more than three lines.
- Each line is one short spoken sentence or two, at most 22 words. More talking by the characters than by the narrator.
- Muslim, Pakistani, Arab, Indian and other families all watch: no alcohol, pork, magic, dating, holidays of one religion, weapons, or real people. Nothing dangerous that a child could copy.
- Things are drawn about as big as a child's head: never say how big or small a thing is compared with a finger, hand or pocket.
- No climbing on furniture, toys or trees, no fire, knives, medicine, deep water, or talking to strangers alone.
- Do not quote the Quran, a hadith, a prophet, or any real saying.
- Do not repeat these stories: ${seen.join(' | ')}

Rules for the picture of each line:
- "on" lists everyone who is seen, 1 to 4 characters, left to right, with an action and a feeling. Whoever speaks must be in "on".
- "prop" lists 0 to 2 things, each "at" a character in "on" (who holds it), or "ground", or "sky". Only show a thing the story really has at that moment.
- The picture must match the words: if a line says it is raining, time is rain; if someone falls, their action is fall.
- Stay in one place for at least 3 lines. Use 4 to 7 places. Only the places and things you can choose from can be drawn, so do not tell about others.
- "who" is the one whose voice is heard. A character only says words they would really say ("I am scared!"), never tells the story about themself; everything told from outside ("Ali was scared") is said by "narrator".
- The feeling and action change as the story changes. Not the same picture twice in a row.
- "who" is "narrator" or a character id. Ids are short lowercase English names.

This is how good and how lively it must be (do not copy its story):
${SAMPLE}`;

async function ask(prompt, shape) {
  return JSON.parse((await free.write({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: shape } })).text || '');
}

// Everything wrong with a story, in words the writer can act on.
function faults(s) {
  const bad = [], need = (ok, msg) => { if (!ok) bad.push(msg); }, cast = s.cast || {}, lines = s.lines || [];
  need(s.title && s.title.length <= 60, 'title is missing or too long'); need(s.lesson, 'lesson is missing'); need(lines.length >= 16 && lines.length <= 56, `${lines.length} lines; write 46`);
  Object.entries(cast).forEach(([id, c]) => { need(/^[a-z]{2,12}$/.test(id) && !['narrator', 'ground', 'sky'].includes(id), `bad id ${id}`); need(WORDS.kind.includes(c.kind), `kind "${c.kind}" cannot be drawn`); need(!c.top || /^#[0-9a-f]{6}$/i.test(c.top), `bad colour ${c.top}`); });
  lines.forEach((l, i) => {
    const at = `line ${i + 1}: `, on = l.on || {}, ids = Object.keys(on);
    need(WORDS.place.includes(l.place), `${at}place "${l.place}"`); need(WORDS.time.includes(l.time), `${at}time "${l.time}"`); need(ids.length >= 1 && ids.length <= 4, `${at}needs 1 to 4 characters in "on"`);
    ids.forEach(id => { const [a, m, more] = String(on[id]).split(' '); need(cast[id], `${at}${id} is not in cast`); need(WORDS.act.includes(a) && WORDS.mood.includes(m) && !more, `${at}"${on[id]}" is not "action feeling"`); });
    need(l.who === 'narrator' || on[l.who], `${at}${l.who} speaks but is not in "on"`);
    (l.prop || []).forEach(p => { const [n, w] = String(p).split('@'); need(WORDS.prop.includes(n) && (on[w] || w === 'ground' || w === 'sky'), `${at}prop "${p}"`); });
    need(typeof l.en === 'string' && l.en.trim() && l.en.split(/\s+/).length <= 34, `${at}text missing or too long`);
  });
  if (bad.length) return bad;
  const said = lines.filter(l => l.who !== 'narrator'), name = id => new RegExp(`^(then |now |so |but )?${id}('s)? (is|was|has|had|looks?|walks?|runs?|sits?|stands?|holds?|wants?|goes|feels?|smiles?|opens?|picks?|closes|takes|puts|jumps?|starts|tries|turns|finds|sees|thinks|stopped|added|looked|walked|ran|sat|went|felt|put|said|took|opened)\\b`, 'i'), told = /^(then |next |later |after that )(he|she|they)\b|\b(he|she) (went|walked|ran|felt|slept)\b/i;
  lines.forEach((l, i) => need(l.who === 'narrator' || !(name(l.who).test(l.en) || told.test(l.en)), `line ${i + 1}: ${l.who} tells the story about themself; let the narrator say it, or write what ${l.who} would say`));
  need(said.length >= lines.length * 0.4, 'characters must speak at least half of the lines'); need(lines.length - said.length >= 4, 'the narrator needs at least 4 lines'); need(new Set(said.map(l => l.who)).size >= 2, 'at least two characters must speak'); need(new Set(said.map(l => l.who)).size <= 3, 'more than three characters speak; give their lines to the others or to the narrator');
  need(new Set(lines.map(l => l.place + l.time)).size >= 3, 'use at least 3 different places or times'); need(new Set(lines.flatMap(l => Object.values(l.on))).size >= 8, 'actions and feelings are too much the same; follow the story');
  lines.forEach((l, i) => { const n = lines[i + 1], m = lines[i + 2]; need(!n || !m || JSON.stringify([l.on, l.place]) !== JSON.stringify([n.on, n.place]) || JSON.stringify(n.on) !== JSON.stringify(m.on), `lines ${i + 1} to ${i + 3} show the same picture`); });
  return bad;
}
// In Arabic "أمي" always means the speaker's own mother, so the storyteller must not say it.
const MOTHER = l => (l === 'ar' ? ' Only a child speaking says "أمي" or "أبي"; in the lines of the narrator Ammi is "الأم" and Abbu is "الأب".' : '');
const SCRIPT = { ur: /[\u0600-\u06ff]/, ar: /[\u0600-\u06ff]/, hi: /[\u0900-\u097f]/ };
// What is wrong with a translation, or nothing.
function wordFaults(t, l, n) {
  if (!t || !Array.isArray(t.lines)) return ['no answer'];
  const all = [t.title, t.lesson, ...t.lines], bad = [];
  if (t.lines.length !== n) bad.push(`${t.lines.length} lines instead of ${n}`);
  all.forEach((v, i) => { if (typeof v !== 'string' || !SCRIPT[l].test(v)) bad.push(`text ${i} is not in the right script: ${v}`); else if (/[A-Za-z]/.test(v) || (l === 'hi' ? /[\u0600-\u06ff]/ : /[\u0900-\u097f]/).test(v)) bad.push(`letters of another script in: ${v}`); });
  return bad;
}
// The last reader goes through every line and hands back only the ones that needed mending.
async function proofread(name, l, english, t, n) {
  const got = await ask(`You are a strict native proofreader of ${name} children's books. Go through every line slowly, one by one. Mend: wrong meaning compared with the English, spelling, gender and plural agreement, verb forms, letters of another script, words that do not exist, and phrases that sound translated. Sound words (honk, quack) must be ones that ${name} children know and that are easy to say aloud. ${MOTHER(l).trim()} Keep the names, keep the lines short, and leave a line that is already right alone. Return only the lines you changed, with their number n (0 = title, 1 = first line).\n${[`0 | ${english.title} | ${t.title}`, ...english.lines.map((e, i) => `${i + 1} | ${typeof e === 'string' ? e : e.text || e.en || JSON.stringify(e)} | ${t.lines[i]}`)].join('\n')}`, obj({ fixes: list(obj({ n: { type: 'INTEGER' }, text: str, why: str })) }));
  const out = { ...t, lines: [...t.lines] };
  for (const f of got.fixes || []) { if (wordFaults({ title: f.text, lesson: f.text, lines: [] }, l, 0).length) continue; if (f.n === 0) out.title = f.text; else if (f.n >= 1 && f.n <= n) out.lines[f.n - 1] = f.text; }
  return wordFaults(out, l, n).length ? t : Object.assign(out, { changed: got.fixes || [] });
}
const okWords = (t, l, n) => !wordFaults(t, l, n).length;

// A second reader, because nobody may be watching when a story is filmed.
const REVIEW = obj({ problems: list(obj({ how: one(['unsafe', 'serious', 'small']), what: str })) });
const judge = async (task, data, onlyUnsafe) => ((await ask(`${task}\nFor each problem say in one short sentence which line and how to fix it. "unsafe" means a child could be harmed by copying it, or it is unsuitable for these families; "serious" means a parent would complain or a child would be misled or lost; everything else is "small". Most good stories have no serious problem.\n${data}`, REVIEW)).problems || []).filter(p => p.how === 'unsafe' || (p.how === 'serious' && !onlyUnsafe)).map(p => p.what);
const judgeStory = (s, onlyUnsafe) => judge('You are a careful editor of films for children aged 3 to 8, watched by Muslim, Pakistani, Arab and Indian families. Check this story for: anything unsafe that a child could copy; anything frightening, cruel, religious, romantic or unsuitable; wrong facts; a story that makes no sense. Then read it line by line as a five year old would: is it clear why each thing happens after the one before? These are serious too: a jump (somebody is about to do one thing, and in the next line they are somewhere else and nobody said why), two lines that contradict each other, a problem or an idea that is forgotten, and an ending that does not come from what the child did. The pictures are simple drawings: small differences between the words and the action, feeling or prop of a line are fine and not problems.', JSON.stringify(loose(s)), onlyUnsafe);
const judgeWords = (name, en, t) => judge(`You are a native editor of ${name} for small children. Compare each line with the English. Check for: wrong meaning, wrong grammar or gender, words that do not exist, and words nobody uses with children. Do not ask for changes of taste.`, JSON.stringify({ english: en, translation: t }));

// The story in English, with its pictures. draft: what an earlier day got done before its free amount
// was used up ({ topic, turn, note, tries, story }); keep: saves it.
async function write(topic, seen, turn = 0, draft = {}, keep = () => {}) {
  let { note = '', story: begun, tries = 0 } = draft, story;
  for (let i = tries; ; i++) {
    // From the sixth try on only unsafe things count: by then the rest has been mended again and again.
    let bad; story = null; try { story = begun || strict(await ask(PROMPT(topic, seen, turn) + note, SHAPE)); begun = null; keep({ topic, turn, note, tries: i, story }); bad = faults(story); if (story.lines.length < 38) bad.push(`only ${story.lines.length} lines; write all 46`); if (!bad.length) bad = await judgeStory(story, i >= 5); } catch (e) { if (e.stop) throw e; bad = [e.message]; }
    if (!bad.length) break;
    console.log(`   try ${i + 1}: ${bad.slice(0, 3).join('; ')}`);
    if (i >= 7) { keep(null); throw new Error('No usable story after 8 tries'); }
    note = story ? `\n\nThis was your last try:\n${JSON.stringify(loose(story))}\n\nReturn the whole story again with these faults repaired:\n- ${bad.slice(0, 12).join('\n- ')}` : note;
    keep({ topic, turn, note, tries: i + 1 });
  }
  return { title: { en: story.title }, lesson: { en: story.lesson }, cast: story.cast, lines: story.lines };
}

// Adds one language to a story, on the day that language is filmed.
async function translate(film, l) {
  const name = LANGS[l], n = film.lines.length, english = { title: film.title.en, lesson: film.lesson.en, lines: film.lines.map(v => (l === 'ar' ? `(${v.who}) ${v.en}` : v.en)) }, text = JSON.stringify(english);
  const kids = Object.entries(film.cast).map(([id, c]) => `${id} is a ${c.kind}`).join(', '); let more = '', best = null;
  for (let i = 0; i < 6; i++) {
    let t = null, bad; try { t = await ask(`Translate this children's film into ${name}. Write what a warm parent would really say aloud, not word for word. Names stay the same names, written in that script. ${l === 'ar' ? 'The name in brackets only says who is speaking; never write it. ' : ''}Match he and she to these characters: ${kids}. Use only the letters of that script.${MOTHER(l)} "lines" must have exactly ${n} strings in the same order.\n${text}${more}`, obj({ title: str, lesson: str, lines: list(str) })); bad = wordFaults(t, l, n); if (!bad.length) { best = t; bad = await judgeWords(name, english, t); } } catch (e) { if (e.stop) throw e; bad = [e.message]; }
    if (!bad.length) break;
    console.log(`   ${l} try ${i + 1}: ${bad.slice(0, 3).join('; ')}`);
    // after two rounds of repairs the editor is only arguing about taste
    if (best === t && t && i >= 2) break;
    more = t ? `\n\nThis was your last try:\n${JSON.stringify(t)}\nReturn all of it again with these repaired:\n- ${bad.slice(0, 12).join('\n- ')}` : '';
  }
  if (!best) throw new Error(`No usable ${l} words`);
  // twice, because a second look still finds things
  for (let i = 0; i < 2; i++) best = await proofread(name, l, english, best, n);
  film.title[l] = best.title; film.lesson[l] = best.lesson; best.lines.forEach((v, j) => { film.lines[j][l] = v.replace(/^\s*\([^)]*\)\s*/, ''); });
  return film;
}

// How a name is written in another language: the word that is in the lines with that name and not in the others.
function nameIn(film, l, id) {
  const words = t => new Set(String(t || '').split(/[^\p{L}\p{M}]+/u).filter(Boolean)), has = v => new RegExp(`\\b${id}\\b`, 'i').test(v.en), yes = film.lines.filter(has), no = film.lines.filter(v => !has(v)), count = {};
  yes.forEach(v => words(v[l]).forEach(w => { count[w] = (count[w] || 0) + 1 / yes.length; })); no.forEach(v => words(v[l]).forEach(w => { if (count[w]) count[w] -= 1 / no.length; }));
  const [w, much] = Object.entries(count).sort((a, b) => b[1] - a[1])[0] || []; return much >= 0.5 ? w : '';
}
// A line the voice cannot say is said with other words.
async function reword(film, l, text) {
  const i = film.lines.findIndex(v => v[l] === text); if (i < 0) return false;
  const names = Object.keys(film.cast).map(id => nameIn(film, l, id)).filter(w => w && text.includes(w));
  const v = (await ask(`In a film for small children, a computer voice cannot pronounce this ${LANGS[l] || 'English'} line. Say the same with other, simple, common words of the same language, as short as it is, without sound words or brackets. ${names.length ? `Keep these names exactly as they are: ${names.join(', ')}. ` : ''}Add no other name.\nLine: ${text}\nMeaning in English: ${film.lines[i].en}`, obj({ line: str }))).line;
  if (!v || v === text || (l !== 'en' && wordFaults({ title: v, lesson: v, lines: [] }, l, 0).length)) return false;
  if (names.some(w => !v.includes(w))) return false;
  if (l !== 'en' && (await judgeWords(LANGS[l], { line: film.lines[i].en }, { line: v })).length) return false;
  film.lines[i][l] = v; return true;
}
module.exports = { nameIn, judgeStory, write, translate, reword, faults, okWords, TOPICS };
