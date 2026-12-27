// backend/animated/learn.js — what the system learns from the channel, every day, without anybody.
// It reads the real views on YouTube, compares every film with others of its language and kind, and lets that
// decide: which theme and kind of story comes next, how a title is written, and which weak title is written anew.
// What it knows is kept in told/learned.md, in words anyone can read.
const DAY = 864e5, OLD = 3; // views of the first three days say little
const middle = a => { const b = [...a].sort((x, y) => x - y); return b.length ? (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2 : 0; };
const age = (v, now) => (now - new Date(v.at)) / DAY;

// How well each of our films did: 0 is usual, 1 is twice as many views as usual, -1 half as many.
function scores(films, now) {
  const seen = films.filter(v => !v.long && v.views >= 0 && age(v, now) >= OLD), out = {}, much = seen.some(v => v.minutes >= 0) ? v => v.minutes || 0 : v => v.views; // minutes watched say more than clicks
  for (const v of seen) {
    if (!v.mark) continue;
    const peers = seen.filter(q => q !== v && q.lang === v.mark.lang && !!q.short === v.mark.short && Math.abs(new Date(q.at) - new Date(v.at)) < 60 * DAY).map(much);
    if (peers.length < 5) continue;
    out[v.id] = Math.max(-4, Math.min(4, Math.log2((much(v) + 3) / (middle(peers) + 3))));
  }
  return out;
}
// Few films prove little, so every average is pulled towards "usual" until there are more.
const mean = list => (list.length ? list.reduce((a, b) => a + b, 0) / (list.length + 2) : 0);
const ofStory = (s, got) => { const all = Object.values(s.sent || {}).flatMap(v => [got[v.id], got[v.id], got[v.short]]).filter(v => v !== undefined); return all.length ? all.reduce((a, b) => a + b, 0) / all.length : undefined; };
function table(told, got, key) { const t = {}; for (const s of told) { const v = ofStory(s, got), k = key(s); if (v !== undefined && k !== undefined) (t[k] = t[k] || []).push(v); } return Object.fromEntries(Object.entries(t).map(([k, l]) => [k, { films: l.length, score: mean(l) }])); }

// Two times out of three what people like best, once something else: otherwise it would never find anything better.
// `not` were used just before, so that the channel never tells the same thing again and again.
function pick(options, known, turn, not = []) {
  const free = options.filter(o => !not.includes(o)), from = free.length ? free : options, liked = from.filter(o => known[o] && known[o].score > 0.1).sort((a, b) => known[b].score - known[a].score);
  if (liked.length && turn % 3) return liked[0];
  const fewest = Math.min(...from.map(o => (known[o] || { films: 0 }).films)), rare = from.filter(o => (known[o] || { films: 0 }).films === fewest); return rare[turn % rare.length];
}

// The language people watch most gets every second film; the others share the rest. A language with few films is
// pulled towards nothing, so one lucky film does not decide alone. Urdu begins: it is what our families search for.
const LANGS = ['ur', 'ar', 'hi', 'en'];
function lead(films, now) {
  const much = l => { const a = films.filter(v => v.lang === l && !v.short && !v.long && v.views >= 0 && age(v, now) >= OLD && age(v, now) < 60).map(v => Math.log2(1 + v.views)); return a.reduce((x, y) => x + y, 0) / (a.length + 3); };
  return [...LANGS].sort((a, b) => much(b) - much(a) || LANGS.indexOf(a) - LANGS.indexOf(b))[0];
}
// What is made next: [story, language], or null for a new story, which always begins in the leading language.
// The other languages get what already did well there first.
function nextWork(told, films, now, first, rests) {
  const got = scores(films, now), sent = told.reduce((a, s) => a + Object.keys(s.sent || {}).length, 0), others = ['ar', 'hi', 'ur', 'en'].filter(l => l !== first), open = l => told.filter(s => !s.refused && !rests(s, now) && !(s.sent && s.sent[l]) && !films.some(v => v.mark && !v.mark.short && v.mark.n === s.n && v.mark.lang === l));
  if (sent % 2 === 0) { const s = open(first)[0]; return s ? [s, first] : null; }
  for (let i = 0; i < 3; i++) { const l = others[((sent - 1) / 2 + i) % 3], list = open(l).sort((a, b) => (ofStory(b, got) || 0) - (ofStory(a, got) || 0) || b.n - a.n); if (list.length) return [list[0], l]; }
  const s = open(first)[0]; return s ? [s, first] : null;
}

// A film with ten times the usual views, and at least a hundred, is a hit: the same children come back, twice at most.
function hit(told, films, now) {
  if (told.slice(-2).some(s => s.of)) return null; let best = null;
  for (const s of told) for (const [l, v] of Object.entries(s.sent || {})) {
    const f = films.find(q => q.id === v.id); if (!f || !(f.views >= 100) || told.filter(q => q.of === s.n).length > 1) continue;
    const usual = middle(films.filter(q => q !== f && q.lang === l && !q.short && !q.long && q.views >= 0 && Math.abs(new Date(q.at) - new Date(f.at)) < 60 * DAY).map(q => q.views)); if (f.views >= 10 * Math.max(1, usual) && (!best || f.views > best.views)) best = { s, views: f.views };
  }
  if (!best) return null; const { s } = best, WHO = { mother: 'their mother', father: 'their father' }, who = Object.entries(s.cast || {}).sort((a, b) => /boy|girl/.test(b[1].kind) - /boy|girl/.test(a[1].kind)).map(([id, c]) => `${id[0].toUpperCase()}${id.slice(1)}, ${WHO[c.kind] || `a ${c.kind}`}`);
  return { topic: `again: ${who.join('; ')}. The same people as in our film "${s.title.en}", which children loved, on another day, with a new small problem that has the same kind of fun (${(s.hook || {}).en || s.topic}). It must be understood without the first film and must not tell it again${told.some(q => q.of === s.n) ? '. It is the third film about them, with quite another problem than the second' : ''}`, of: s.n };
}
// The same people look the same again.
const sameLook = (s, old) => { for (const [id, c] of Object.entries(old.cast || {})) if (s.cast && s.cast[id] && s.cast[id].kind === c.kind) s.cast[id] = { ...s.cast[id], ...c }; return s; };

// The next story: a theme, a topic of it that was not told lately, and a turn that gives the kind of story.
function nextStory(told, films, now, { THEMES, KINDS }, turn, tried = [], trend = null) {
  const again = !tried.length && hit(told, films, now), wished = ((trend || {}).topics || []).map(t => t.topic).filter(t => !tried.includes(t) && !told.some(s => s.topic === t));
  const got = scores(films, now), themeOf = t => Object.keys(THEMES).find(k => THEMES[k].includes(t)), total = Object.values(THEMES).flat().length, lately = [...told.slice(-Math.floor(total * 0.7)).map(s => s.topic), ...tried];
  const open = Object.keys(THEMES).filter(k => THEMES[k].some(t => !lately.includes(t))), theme = pick(open.length ? open : Object.keys(THEMES), table(told, got, s => themeOf(s.topic)), told.length + tried.length, told.slice(-2).map(s => themeOf(s.topic)));
  const left = THEMES[theme].filter(t => !lately.includes(t)), topics = left.length ? left : THEMES[theme], kinds = KINDS.map((_, i) => i), kind = pick(kinds, table(told, got, s => (s.turn === undefined ? undefined : s.turn % KINDS.length)), told.length + 1, told.slice(-4).filter(s => s.turn !== undefined).map(s => s.turn % KINDS.length));
  const plan = { topic: topics[turn % topics.length], turn: turn + ((kind - (turn % KINDS.length)) + KINDS.length) % KINDS.length };
  // a second part of a hit first; then every other new story comes from what people watch now
  if (again) return { ...plan, ...again }; const by = told.length ? told[told.length - 1].from : ''; return wished.length && by !== 'watched' ? { ...plan, topic: wished[0], from: 'watched' } : plan;
}

// Which game of the app is shown at the end.
const ending = (told, films, now, names) => pick(names, table(told, scores(films, now), s => s.app), told.length, told.slice(-1).map(s => s.app));

// Three ways to write a title. Which one works is counted for each language by itself.
const STYLES = {
  question: 'The title is the one open question that makes a child want to know the answer.',
  picture: 'The title names the one odd picture of this story that nobody would expect, in plain words.',
  search: 'The title begins with the words parents type when they look for a story for their child, then says exactly what this one is about.',
};
function style(told, films, now, lang) {
  const got = scores(films, now), t = {}, mine = told.map(s => (s.sent || {})[lang]).filter(Boolean);
  for (const v of mine) if (v.style && !v.again && got[v.id] !== undefined) (t[v.style] = t[v.style] || []).push(got[v.id]);
  return pick(Object.keys(STYLES), Object.fromEntries(Object.entries(t).map(([k, l]) => [k, { films: l.length, score: mean(l) }])), mine.length, mine.slice(-1).map(v => v.style));
}

// The titles people opened most and least, as an example for the next one.
function titles(films, now, lang) {
  const all = films.filter(v => v.lang === lang && !v.short && v.views >= 0 && age(v, now) >= OLD && age(v, now) < 240).sort((a, b) => b.views - a.views), good = all.filter(v => v.views >= 20).slice(0, 5); if (!good.length) return '';
  const weak = all.filter(v => v.views < good[good.length - 1].views / 4).slice(-3), line = v => `- ${v.title} (${v.views} views)`;
  return `Titles on this channel that people opened most:\n${good.map(line).join('\n')}${weak.length ? `\nTitles nobody opened:\n${weak.map(line).join('\n')}` : ''}\nLearn what makes the first ones inviting. Never copy their words, names or subject.`;
}
// For the storyteller: our own stories, by what viewers thought of them.
function liking(told, films, now) {
  const got = scores(films, now), all = told.map(s => [ofStory(s, got), s]).filter(v => v[0] !== undefined).sort((a, b) => b[0] - a[0]); if (all.length < 4) return '';
  const say = ([, s]) => `- ${s.title.en}: ${(s.hook || {}).en || s.topic}`; return `Of the earlier films, viewers liked these best:\n${all.slice(0, 3).map(say).join('\n')}\nand these least:\n${all.slice(-2).map(say).join('\n')}\nUnderstand why, and tell something entirely different that is at least as inviting as the best.`;
}

// One weak film a day may get a new title: ten days old, fewer views than usual, and never twice.
function weakest(told, films, now) {
  const got = scores(films, now), all = told.flatMap(s => Object.entries(s.sent || {}).map(([lang, v]) => ({ s, lang, v, film: films.find(f => f.id === v.id) }))).filter(q => q.film && !q.v.again && age(q.film, now) >= 10 && age(q.film, now) < 90 && got[q.v.id] <= -0.4);
  return all.sort((a, b) => got[a.v.id] - got[b.v.id])[0] || null;
}

// Everything that must be right before a title and its text go out.
const LETTERS = { en: /[A-Za-z]/, ur: /[\u0600-\u06ff]/, ar: /[\u0600-\u06ff]/, hi: /[\u0900-\u097f]/ };
// Links, hashtags and the name Kirdaar are in English letters everywhere, so they say nothing about the language.
// After the first | stand the words Urdu and Hindi parents type in English letters.
const mostly = (t, lang) => { const all = (/^(ur|hi)$/.test(lang) ? t.replace(/\|[ A-Za-z0-9'|]+(?=#|$)/g, '') : t).replace(/#[^\s#]+|https?:\S+|Kirdaar/g, "").match(/\p{L}/gu) || []; return all.length > 0 && all.filter(c => LETTERS[lang].test(c)).length > all.length * 0.6; };
const words = t => new Set(String(t).split('|')[0].toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(w => w.length > 2)), alike = (a, b) => { const x = words(a), y = words(b), both = [...x].filter(w => y.has(w)).length; return both / Math.max(1, Math.min(x.size, y.size)); };
function textFaults(meta, lang, earlier = [], short = false) {
  const bad = [], need = (ok, msg) => { if (!ok) bad.push(msg); }, title = String(meta.title || ''), text = String(meta.description || ''), tags = text.match(/#[^\s#]+/g) || [];
  need([...title].length >= 12 && [...title].length <= 95, 'the title must have 12 to 95 letters'); need(mostly(title, lang) && mostly(text, lang), 'title or text is not in the right language');
  need(!/[A-Z]{5,}/.test(title.replace(/#\S+/g, '')) && !/[!?]{2,}/.test(title), 'no shouting in the title'); need(!/100 ?%|\bfree money|\bguarantee|\bbest ever\b/i.test(title + text), 'no promises');
  need(words(title).size < 3 || !earlier.some(t => alike(t, title) >= 0.8), 'the title is nearly the same as an earlier one'); need(text.includes('play.google.com/store/apps/details?id=com.kirdaar.app'), 'the link to the app is missing');
  need([...text.replace(/#[^\s#]+|https?:\S+/g, '').trim()].length >= 80, 'the text is too short'); need(tags.length >= 3 && tags.length <= 15, `${tags.length} hashtags; 3 to 15 are right`); need(!short || /#shorts/i.test(title), '#Shorts is missing');
  return bad;
}

const NAMES = { ar: 'Arabic', hi: 'Hindi', ur: 'Urdu', en: 'English' };
function report(told, films, now, { THEMES, KINDS }) {
  const got = scores(films, now), num = v => (v > 0 ? '+' : '') + v.toFixed(1), rows = t => Object.entries(t).sort((a, b) => b[1].score - a[1].score).map(([k, v]) => `- ${k}: ${num(v.score)} (${v.films} stories)`).join('\n') || '- not enough views yet';
  const time = (l, short, from, to) => { const a = films.filter(v => v.lang === l && !!v.short === short && v.views >= 0 && age(v, now) >= from && age(v, now) < to).map(v => v.views); return a.length ? `${middle(a)} (${a.length} videos)` : 'none'; };
  const again = told.flatMap(s => Object.entries(s.sent || {}).filter(([, v]) => v.again).map(([l, v]) => { const f = films.find(q => q.id === v.id); return `- ${NAMES[l]}: "${v.again.from}" → "${v.again.title}", views ${v.again.views} → ${f ? f.views : '?'}`; }));
  return `# What the system has learned\n\nWritten by itself on ${new Date(now).toISOString().slice(0, 10)}. 0 is usual, +1 is twice as many views as usual, -1 half as many.\n\n## Usual views of one video\n\n| Language | Films of the last 4 weeks | the 4 weeks before | Shorts of the last 4 weeks | the 4 weeks before |\n|---|---|---|---|---|\n${Object.keys(NAMES).map(l => `| ${NAMES[l]} | ${time(l, false, OLD, 31)} | ${time(l, false, 31, 59)} | ${time(l, true, OLD, 31)} | ${time(l, true, 31, 59)} |`).join('\n')}\n\n## Themes\n\n${rows(table(told, got, s => s.of ? 'second part of a loved film' : s.from === 'watched' ? 'taken from what people watch now' : Object.keys(THEMES).find(k => THEMES[k].includes(s.topic))))}\n\n## Kinds of story\n\n${rows(table(told, got, s => (s.turn === undefined ? undefined : KINDS[s.turn % KINDS.length].split('.')[0])))}\n\n## The game shown at the end\n\n${rows(table(told, got, s => s.app))}\n\n## Weak titles written anew\n\n${again.slice(-20).join('\n') || '- none yet'}\n`;
}
module.exports = { lead, nextWork, hit, sameLook, ending, scores, pick, nextStory, STYLES, style, titles, liking, weakest, textFaults, report };
