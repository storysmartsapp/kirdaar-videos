// backend/animated/makeDaily.js — the daily film, made only with free tools.
// One story is told in four languages: one language a day, each with its short.
//   node animated/makeDaily.js            make the next film into output/ (nothing leaves this computer)
//   node animated/makeDaily.js --upload   make films and put them in the queue on YouTube (channel.js)
// It keeps everything it has done: the stories in animated/told/, good voice lines in output/voices/.
// When a free daily amount is used up it stops, and goes on from the same place the next day.
const path = require('path'), fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
// Whatever is called from here gets the free key or none at all.
process.env.GEMINI_API_KEY = process.env.GEMINI_FREE_KEY || 'none';
const free = require('./free'); process.env.KIRDAAR_SMALL_MODEL = free.SMALL;
const words = require('./writeStory'), queue = require('./channel'), learn = require('./learn');
const OUT = path.join(__dirname, '..', 'output'), TOLD = path.join(__dirname, 'told');
const ORDER = ['ar', 'hi', 'ur', 'en'], NAMES = { en: 'English', ar: 'Arabic', hi: 'Hindi', ur: 'Urdu' };
const STOCK = 8, LOW = 3, MINUTES = +process.env.KIRDAAR_MINUTES || 100; // no new film is begun after this long

// Everything that touches the world, so that a test can put something else in its place.
function real(upload) {
  const { makeStory, checkFilm, sheets } = require('./makeAnimated'), seo = require('../generateSEO'), editor = require('./editor'), tube = upload && require('../uploadYouTube');
  let youtube; if (upload) youtube = require('googleapis').google.youtube({ version: 'v3', auth: tube.getAuth() });
  const text = (s, l) => ({ title: s.title[l], lesson: s.lesson[l], scenes: s.lines.map(v => v[l]), audience: 'kids' });
  // The words of a video. They are written, checked by rule and by a second reader, and written again if something is wrong.
  const invite = (m, l) => { const cta = seo.APP_CTA[NAMES[l]], rest = m.description.split(cta).join('').trim().split('\n\n'); rest.splice(1, 0, cta); return { ...m, description: rest.join('\n\n').replace(/\n{3,}/g, '\n\n') }; };
  const worded = async (s, l, ask, simple, { short, earlier, note }) => {
    let more = ''; for (let go = 1; go <= 3; go++) try {
      const m = invite(await ask(`${note}${more}`), l); if (short && !/#shorts/i.test(m.title)) m.title = `${[...m.title].slice(0, 80).join('')} #Shorts`;
      let bad = learn.textFaults(m, l, earlier, short);
      if (!bad.length) bad = await words.judge(`You check the title and text of a children's video in ${NAMES[l]} before it is published. Serious is only: something that does not happen in the story, giving the ending away, an exaggeration or promise, wrong grammar, or words nobody would use. The line about the app, the links and the hashtags are always right.`, JSON.stringify({ title: m.title, text: m.description, story: s.lines.map(v => v.en).join(' ') })).catch(() => []);
      if (!bad.length) return m; console.log(`   words, try ${go}: ${bad.slice(0, 2).join('; ')}`); more = `\nYour last title was "${m.title}". Repair this: ${bad.slice(0, 5).join('; ')}`;
    } catch (e) { console.log(`   words, try ${go}: ${e.message.slice(0, 120)}`); if (e.stop) break; }
    console.log('   simple title and text'); return invite(simple(), l);
  };
  // Under every film: the way to all stories in the same language, so that one film leads to the next.
  const lists = {}, listOf = async l => (lists[l] = lists[l] || await tube.ensurePlaylist(youtube, tube.PLAYLISTS[l]));
  const withMore = async (text, l) => { try { return seo.addMore(text, NAMES[l], await listOf(l)); } catch (e) { console.log(`   ⚠️ playlist link: ${e.message.slice(0, 80)}`); return text; } };
  const noteFor = (s, l, style, films, now) => `How to write the title: ${learn.STYLES[style]}\n${s.hook && s.hook[l] ? `The open question of this film: ${s.hook[l]}\n` : ''}${learn.titles(films, now, l)}\nThe first sentence of the description says in plain words what the film is about, as a parent would search for it.`;
  const filmWords = (s, l, style, films, now) => worded(s, l, note => seo.makeSEO(text(s, l), NAMES[l], note), () => { const m = seo.finish(text(s, l), NAMES[l], {}); return { ...m, description: seo.appendAppCTA(m.description, NAMES[l]) }; }, { earlier: films.filter(v => v.lang === l && !v.short && !(v.mark && v.mark.n === s.n)).slice(0, 150).map(v => v.title), note: noteFor(s, l, style, films, now) });
  return {
    now: () => Date.now(), ...words, learns: true, HOOKS: require('./makeAnimated').HOOKS,
    report: v => fs.writeFileSync(path.join(TOLD, 'learned.md'), v),
    // A new title and text for a film few people opened. Everything else of the video stays as it is.
    renew: async (s, l, id, style, films) => {
      const was = (await youtube.videos.list({ part: ['snippet'], id: [id] }, { timeout: 30000 })).data.items[0]; if (!was || !queue.markOf(was.snippet.description)) return '';
      const m = await filmWords(s, l, style, films, Date.now()); if (m.title === was.snippet.title) return ''; m.description = await withMore(m.description, l);
      await youtube.videos.update({ part: ['snippet'], requestBody: { id, snippet: { title: m.title.slice(0, 95), description: `${m.description}\n\n${queue.mark(s.n, l)}`.slice(0, 4900), tags: (m.tags || []).slice(0, 30), categoryId: was.snippet.categoryId, defaultLanguage: l, defaultAudioLanguage: l } } }, { timeout: 30000 }); return m.title;
    },
    ready: async () => { if (!process.env.GEMINI_FREE_KEY) throw new Error('GEMINI_FREE_KEY is missing'); if (upload) await tube.verifyCorrectChannel(youtube); },
    told: () => (fs.existsSync(TOLD) ? fs.readdirSync(TOLD).filter(f => /^\d+\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(TOLD, f), 'utf-8'))).sort((a, b) => a.n - b.n) : []),
    keep: s => { fs.mkdirSync(TOLD, { recursive: true }); fs.writeFileSync(path.join(TOLD, `${s.n}.json`), JSON.stringify(s, null, 1)); },
    draft: () => { const f = path.join(TOLD, 'draft.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : null; },
    keepDraft: v => { const f = path.join(TOLD, 'draft.json'); fs.mkdirSync(TOLD, { recursive: true }); if (v) fs.writeFileSync(f, JSON.stringify(v, null, 1)); else fs.rmSync(f, { force: true }); },
    // the content editor: first the drawn story, later the finished film
    edit: async s => editor.pictures(s, sheets), approve: (s, l, f) => editor.approve(s, l, f),
    films: () => (upload ? queue.films(youtube) : []),
    film: async (s, l) => {
      fs.mkdirSync(OUT, { recursive: true }); const f = { film: path.join(OUT, `kirdaar-${s.n}-${l}.mp4`), short: path.join(OUT, `kirdaar-${s.n}-${l}-short.mp4`), thumb: path.join(OUT, `kirdaar-${s.n}-${l}.png`) };
      await makeStory(s, l, f); checkFilm(f.film, s.lines.length * 2); checkFilm(f.short, 15, '1080x1920'); return f;
    },
    send: async (s, l, f, publishAt, style = 'question', films = []) => {
      const meta = await filmWords(s, l, style, films, Date.now());
      meta.description = `${await withMore(meta.description, l)}\n\n${queue.mark(s.n, l)}`;
      const id = await tube.uploadOne(youtube, l, f.film, f.thumb, meta, 'kids', publishAt);
      try { await tube.addToPlaylist(youtube, await listOf(l), id); } catch (e) { console.log(`   ⚠️ playlist: ${e.message.slice(0, 80)}`); }
      return id;
    },
    sendShort: async (s, l, f, id, publishAt) => {
      const link = `https://youtu.be/${id}`, meta = await worded(s, l, note => seo.makeShortSEO(text(s, l), NAMES[l], link, note), () => ({ title: `${[...((s.hook || {})[l] || s.title[l])].slice(0, 80).join('')} #Shorts`, description: seo.appendAppCTA(`${s.title[l]}\n\n▶️ ${link}`, NAMES[l]), tags: [] }), { short: true, earlier: [], note: s.hook && s.hook[l] ? `The open question of this film, a good start for the title: ${s.hook[l]}` : '' });
      meta.description += `\n\n${queue.mark(s.n, l, true)}`;
      return tube.uploadOne(youtube, `${l}-short`, f.short, null, meta, 'kids', publishAt);
    },
  };
}

// The first film that is not made yet: story by story, language by language.
// A story that could not be finished rests for two days, so that it never holds up the ones behind it.
const rests = (s, now) => (s.failed || []).some(t => now - t < 1.5 * 864e5);
function nextFilm(told, films, now = 0) {
  for (const s of told) if (!s.refused && !rests(s, now)) for (const l of ORDER) if (!(s.sent && s.sent[l]) && !films.some(v => v.mark && v.mark.n === s.n && v.mark.lang === l && !v.mark.short)) return [s, l];
  return null;
}

async function run(d, upload, say = console.log) {
  await d.ready(); const begun = d.now(), fresh = [], tried = []; let made = 0, refused = 0, missed = 0;
  // YouTube may need some minutes before it lists what was just sent.
  const all = async () => { const seen = await d.films(); return [...seen, ...fresh.filter(v => !seen.some(q => q.id === v.id))]; };
  for (;;) {
    const films = await all(), why = upload && queue.rival(films, d.now()); if (why) throw new Error(`Nothing was made: ${why}`);
    if (upload && queue.waiting(films, d.now()) >= STOCK) { say(`${STOCK} films are waiting. Enough for now.`); break; }
    if (made && (!upload || d.now() - begun > MINUTES * 6e4)) break;
    let on = null, sending = false;
    try {
      const told = d.told(); let work = nextFilm(told, films, d.now());
      if (!work) {
        const n = (told.length ? told[told.length - 1].n : 0) + 1, seen = told.slice(-40).map(s => [s.title.en, (s.lines[0] || {}).en, (s.lines[0] || {}).place, Object.entries(s.lines.reduce((a, v) => ({ ...a, [v.place]: (a[v.place] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0][0]].join(' | ')), draft = d.draft() || {}; const turn = Math.floor(d.now() / 864e5);
        // A topic not told lately. The day chooses it, so one that gave no good story today is not tried again tomorrow.
        const lately = told.slice(-Math.floor(d.TOPICS.length * 0.7)).map(s => s.topic), left = d.TOPICS.filter(t => !lately.includes(t)), plan = d.learns ? learn.nextStory(told, films, d.now(), d, turn, tried) : { topic: left[(turn + tried.length) % left.length], turn }, topic = draft.topic || plan.topic; tried.push(topic);
        const s = { n, topic, turn: draft.turn || plan.turn, ...await d.write(topic, seen, draft.turn || plan.turn, draft, d.keepDraft, d.learns ? learn.liking(told, films, d.now()) : '') }; d.keep(s); d.keepDraft(null); say(`📖 Story ${n}: ${s.title.en}`); work = [s, ORDER[0]];
      }
      const [s, l] = work; on = s;
      if (d.edit && !s.looked && Object.keys(s.title).length === 1) { const n = await d.edit(s); d.keep(s); say(`🧐 The editor has seen every picture of story ${s.n}, ${n} lines mended`); }
      if (!s.title[l]) { await d.translate(s, l); d.keep(s); }
      if (d.learns && !s.app) { s.app = learn.ending(told.filter(q => q.n < s.n), films, d.now(), d.HOOKS); d.keep(s); }
      let files; for (let go = 1; !files; go++) try { files = await d.film(s, l); } catch (e) {
        if (e.stop || go === 4) throw e;
        say(`   ${e.message}`); for (const text of e.unsaid || []) if (await d.reword(s, l, text)) d.keep(s);
      }
      if (d.approve) try { await d.approve(s, l, files); say(`👍 The editor lets story ${s.n} ${l} go out`); } catch (e) {
        if (!e.refused) throw e;
        s.refused = e.message; d.keep(s); say(`✋ Story ${s.n} ${l}: ${e.message}. The next story is told instead.`);
        if (++refused > 2) throw new Error(`Three films in a row were held back: ${e.message}`);
        continue;
      }
      if (upload) {
        sending = true; delete s.failed;
        const at = queue.slot(films, d.now()), style = d.learns && learn.style(told, films, d.now(), l), id = await d.send(s, l, files, at, style, films); s.sent = { ...s.sent, [l]: { id, at, ...(style ? { style } : {}) } }; d.keep(s); fresh.push({ id, at, title: s.title[l], mark: { n: s.n, lang: l, short: false } });
        for (let go = 1; go <= 2 && !s.sent[l].short; go++) try { s.sent[l].short = await d.sendShort(s, l, files, id, at); d.keep(s); } catch (e) { say(`   ⚠️ short: ${e.message}`); }
        say(`📅 Story ${s.n} ${l} comes out ${at}`);
      }
      made++;
    } catch (e) {
      if (!e.daily) {
        // One bad film must not stop the channel: it rests, the next story is told. The third time it is given up.
        if (e.stop || sending || ++missed > 2) throw e;
        if (on) { on.failed = [...(on.failed || []), d.now()]; if (on.failed.length > 2) on.refused = `Could not be made three times: ${e.message}`.slice(0, 300); d.keep(on); }
        say(`↪️ ${on ? `Story ${on.n}` : 'A new story'} did not work today: ${e.message}. Another one is told.`); continue;
      }
      say(`⏸️ ${e.message}. Everything so far is kept; it goes on tomorrow.`); break;
    }
  }
  if (!upload) return;
  // What people watched decides what comes next. If this fails, the films go on without it.
  if (d.learns) try {
    const told = d.told(), seen = await all(), weak = learn.weakest(told, seen, d.now());
    if (weak) { const { s, lang, v, film } = weak, style = learn.style(told.filter(q => q !== s), seen, d.now(), lang), title = await d.renew(s, lang, v.id, style, seen); v.again = { at: new Date(d.now()).toISOString(), views: film.views, from: film.title, title: title || film.title }; d.keep(s); if (title) say(`✏️ New title for a film few people opened: ${film.title} → ${title}`); }
    d.report(learn.report(d.told(), seen, d.now(), d));
  } catch (e) { say(`   nothing learned today: ${e.message}`); }
  // An early warning by email, long before the channel runs dry.
  const films = await all(), left = queue.waiting(films, d.now()); say(`${made} made now, ${left} waiting.`);
  if (!left) throw new Error('No film is waiting: tomorrow would stay empty. The next run tries again');
  // Not in the first days, while the stock is still being built.
  if (left < LOW && films.filter(v => v.mark && !v.mark.short).length > STOCK) throw new Error(`Only ${left} films are waiting. Please look at the last runs`);
}
module.exports = { run, nextFilm, ORDER };
if (require.main === module) { const up = process.argv.includes('--upload'); run(real(up), up).then(() => console.log('Requests used:', free.used)).catch(e => { console.log('Requests used:', free.used); console.error('❌', e.message); process.exit(1); }); }
