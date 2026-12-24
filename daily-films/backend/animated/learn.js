// backend/animated/learn.js — what the system learns from the channel, every day, without anybody.
// It reads the real views on YouTube, compares every film with others of its language and kind, and lets that
// decide: which theme and kind of story comes next, how a title is written, and which weak title is written anew.
// What it knows is kept in told/learned.md, in words anyone can read.
const DAY = 864e5, OLD = 3; // views of the first three days say little
const middle = a => { const b = [...a].sort((x, y) => x - y); return b.length ? (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2 : 0; };
const age = (v, now) => (now - new Date(v.at)) / DAY;

// How well each of our films did: 0 is usual, 1 is twice as many views as usual, -1 half as many.
function scores(films, now) {
  const seen = films.filter(v => v.views >= 0 && age(v, now) >= OLD), out = {};
  for (const v of seen) {
    if (!v.mark) continue;
    const peers = seen.filter(q => q !== v && q.lang === v.mark.lang && !!q.short === v.mark.short && Math.abs(new Date(q.at) - new Date(v.at)) < 60 * DAY).map(q => q.views);
    if (peers.length < 5) continue;
    out[v.id] = Math.max(-4, Math.min(4, Math.log2((v.views + 3) / (middle(peers) + 3))));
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

// The next story: a theme, a topic of it that was not told lately, and a turn that gives the kind of story.
function nextStory(told, films, now, { THEMES, KINDS }, turn, tried = []) {
  const got = scores(films, now), themeOf = t => Object.keys(THEMES).find(k => THEMES[k].includes(t)), total = Object.values(THEMES).flat().length, lately = [...told.slice(-Math.floor(total * 0.7)).map(s => s.topic), ...tried];
  const open = Object.keys(THEMES).filter(k => THEMES[k].some(t => !lately.includes(t))), theme = pick(open.length ? open : Object.keys(THEMES), table(told, got, s => themeOf(s.topic)), told.length + tried.length, told.slice(-2).map(s => themeOf(s.topic)));
  const left = THEMES[theme].filter(t => !lately.includes(t)), topics = left.length ? left : THEMES[theme], kinds = KINDS.map((_, i) => i), kind = pick(kinds, table(told, got, s => (s.turn === undefined ? undefined : s.turn % KINDS.length)), told.length + 1, told.slice(-4).filter(s => s.turn !== undefined).map(s => s.turn % KINDS.length));
  return { topic: topics[turn % topics.length], turn: turn + ((kind - (turn % KINDS.length)) + KINDS.length) % KINDS.length };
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
const mostly = (t, lang) => { const all = t.replace(/#[^\s#]+|https?:\S+|Kirdaar/g, "").match(/\p{L}/gu) || []; return all.length > 0 && all.filter(c => LETTERS[lang].test(c)).length > all.length * 0.6; };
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
  return `# What the system has learned\n\nWritten by itself on ${new Date(now).toISOString().slice(0, 10)}. 0 is usual, +1 is twice as many views as usual, -1 half as many.\n\n## Usual views of one video\n\n| Language | Films of the last 4 weeks | the 4 weeks before | Shorts of the last 4 weeks | the 4 weeks before |\n|---|---|---|---|---|\n${Object.keys(NAMES).map(l => `| ${NAMES[l]} | ${time(l, false, OLD, 31)} | ${time(l, false, 31, 59)} | ${time(l, true, OLD, 31)} | ${time(l, true, 31, 59)} |`).join('\n')}\n\n## Themes\n\n${rows(table(told, got, s => Object.keys(THEMES).find(k => THEMES[k].includes(s.topic))))}\n\n## Kinds of story\n\n${rows(table(told, got, s => (s.turn === undefined ? undefined : KINDS[s.turn % KINDS.length].split('.')[0])))}\n\n## The game shown at the end\n\n${rows(table(told, got, s => s.app))}\n\n## Weak titles written anew\n\n${again.slice(-20).join('\n') || '- none yet'}\n`;
}
module.exports = { ending, scores, pick, nextStory, STYLES, style, titles, liking, weakest, textFaults, report };
