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
const words = require('./writeStory'), queue = require('./channel');
const OUT = path.join(__dirname, '..', 'output'), TOLD = path.join(__dirname, 'told');
const ORDER = ['ar', 'hi', 'ur', 'en'], NAMES = { en: 'English', ar: 'Arabic', hi: 'Hindi', ur: 'Urdu' };
const STOCK = 8, LOW = 3, MINUTES = +process.env.KIRDAAR_MINUTES || 100; // no new film is begun after this long

// Everything that touches the world, so that a test can put something else in its place.
function real(upload) {
  const { makeStory, checkFilm, sheets } = require('./makeAnimated'), seo = require('../generateSEO'), editor = require('./editor'), tube = upload && require('../uploadYouTube');
  let youtube; if (upload) youtube = require('googleapis').google.youtube({ version: 'v3', auth: tube.getAuth() });
  const text = (s, l) => ({ title: s.title[l], lesson: s.lesson[l], scenes: s.lines.map(v => v[l]), audience: 'kids' });
  return {
    now: () => Date.now(), ...words,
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
    send: async (s, l, f, publishAt) => {
      const meta = await seo.makeSEO(text(s, l), NAMES[l]).catch(e => { console.log(`   simple title and text (${e.message})`); const m = seo.finish(text(s, l), NAMES[l], {}); return { ...m, description: seo.appendAppCTA(m.description, NAMES[l]) }; });
      meta.description += `\n\n${queue.mark(s.n, l)}`;
      const id = await tube.uploadOne(youtube, l, f.film, f.thumb, meta, 'kids', publishAt);
      try { await tube.addToPlaylist(youtube, await tube.ensurePlaylist(youtube, tube.PLAYLISTS[l]), id); } catch (e) { console.log(`   ⚠️ playlist: ${e.message.slice(0, 80)}`); }
      return id;
    },
    sendShort: async (s, l, f, id, publishAt) => {
      const link = `https://youtu.be/${id}`, meta = await seo.makeShortSEO(text(s, l), NAMES[l], link).catch(() => ({ title: `${[...s.title[l]].slice(0, 70).join('')} #Shorts`, description: seo.appendAppCTA(`▶️ ${link}`, NAMES[l]), tags: [] }));
      if (!/#shorts/i.test(meta.title)) meta.title = `${[...meta.title].slice(0, 80).join('')} #Shorts`;
      meta.description += `\n\n${queue.mark(s.n, l, true)}`;
      return tube.uploadOne(youtube, `${l}-short`, f.short, null, meta, 'kids', publishAt);
    },
  };
}

// The first film that is not made yet: story by story, language by language.
function nextFilm(told, films) {
  for (const s of told) if (!s.refused) for (const l of ORDER) if (!(s.sent && s.sent[l]) && !films.some(v => v.mark && v.mark.n === s.n && v.mark.lang === l && !v.mark.short)) return [s, l];
  return null;
}

async function run(d, upload, say = console.log) {
  await d.ready(); const begun = d.now(), fresh = []; let made = 0, refused = 0;
  // YouTube may need some minutes before it lists what was just sent.
  const all = async () => { const seen = await d.films(); return [...seen, ...fresh.filter(v => !seen.some(q => q.id === v.id))]; };
  for (;;) {
    const films = await all(), why = upload && queue.rival(films, d.now()); if (why) throw new Error(`Nothing was made: ${why}`);
    if (upload && queue.waiting(films, d.now()) >= STOCK) { say(`${STOCK} films are waiting. Enough for now.`); break; }
    if (made && (!upload || d.now() - begun > MINUTES * 6e4)) break;
    try {
      const told = d.told(); let work = nextFilm(told, films);
      if (!work) {
        const n = (told.length ? told[told.length - 1].n : 0) + 1, seen = told.slice(-40).map(s => [s.title.en, (s.lines[0] || {}).en, (s.lines[0] || {}).place, Object.entries(s.lines.reduce((a, v) => ({ ...a, [v.place]: (a[v.place] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0][0]].join(' | ')), draft = d.draft() || {}; const turn = Math.floor(d.now() / 864e5);
        // A topic not told lately. The day chooses it, so one that gave no good story today is not tried again tomorrow.
        const lately = told.slice(-Math.floor(d.TOPICS.length * 0.7)).map(s => s.topic), left = d.TOPICS.filter(t => !lately.includes(t)), topic = draft.topic || left[turn % left.length];
        const s = { n, topic, ...await d.write(topic, seen, draft.turn || turn, draft, d.keepDraft) }; d.keep(s); d.keepDraft(null); say(`📖 Story ${n}: ${s.title.en}`); work = [s, ORDER[0]];
      }
      const [s, l] = work;
      if (d.edit && !s.looked && Object.keys(s.title).length === 1) { const n = await d.edit(s); d.keep(s); say(`🧐 The editor has seen every picture of story ${s.n}, ${n} lines mended`); }
      if (!s.title[l]) { await d.translate(s, l); d.keep(s); }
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
        const at = queue.slot(films, d.now()), id = await d.send(s, l, files, at); s.sent = { ...s.sent, [l]: { id, at } }; d.keep(s); fresh.push({ id, at, title: s.title[l], mark: { n: s.n, lang: l, short: false } });
        for (let go = 1; go <= 2 && !s.sent[l].short; go++) try { s.sent[l].short = await d.sendShort(s, l, files, id, at); d.keep(s); } catch (e) { say(`   ⚠️ short: ${e.message}`); }
        say(`📅 Story ${s.n} ${l} comes out ${at}`);
      }
      made++;
    } catch (e) { if (!e.daily) throw e; say(`⏸️ ${e.message}. Everything so far is kept; it goes on tomorrow.`); break; }
  }
  if (!upload) return;
  // An early warning by email, long before the channel runs dry.
  const films = await all(), left = queue.waiting(films, d.now()); say(`${made} made now, ${left} waiting.`);
  if (!left) throw new Error('No film is waiting: tomorrow would stay empty. The next run tries again');
  // Not in the first days, while the stock is still being built.
  if (left < LOW && films.filter(v => v.mark && !v.mark.short).length > STOCK) throw new Error(`Only ${left} films are waiting. Please look at the last runs`);
}
module.exports = { run, nextFilm, ORDER };
if (require.main === module) { const up = process.argv.includes('--upload'); run(real(up), up).then(() => console.log('Requests used:', free.used)).catch(e => { console.log('Requests used:', free.used); console.error('❌', e.message); process.exit(1); }); }
