// backend/animated/makeDaily.js — the daily film, made only with free tools.
// One story is told in four languages: one language a day, each with its short.
//   node animated/makeDaily.js            make the next film into output/ (nothing leaves this computer)
//   node animated/makeDaily.js --upload   make films and put them in the queue on YouTube (channel.js)
// Every day it also looks at yesterday's films, at what families watch now (market.js), learns from both (learn.js),
// gives old films better search words, and once a week joins stories into one long film (long.js).
// What it found is written in told/today.md.
// It keeps everything it has done: the stories in animated/told/, good voice lines in output/voices/.
// When a free daily amount is used up it stops, and goes on from the same place the next day.
const path = require('path'), fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
// Whatever is called from here gets the free key or none at all.
process.env.GEMINI_API_KEY = process.env.GEMINI_FREE_KEY || 'none';
const free = require('./free'); process.env.KIRDAAR_SMALL_MODEL = free.SMALL;
const words = require('./writeStory'), queue = require('./channel'), learn = require('./learn'), market = require('./market'), long = require('./long');
const OUT = path.join(__dirname, '..', 'output'), TOLD = path.join(__dirname, 'told');
const ORDER = ['ar', 'hi', 'ur', 'en'], NAMES = { en: 'English', ar: 'Arabic', hi: 'Hindi', ur: 'Urdu' };
const STOCK = 8, LOW = 3, MINUTES = +process.env.KIRDAAR_MINUTES || 100, LAST = 95; // no new film is begun after this long

// Everything that touches the world, so that a test can put something else in its place.
function real(upload) {
  const { makeStory, checkFilm, sheets, doubt } = require('./makeAnimated'), check = require('./check'), seo = require('../generateSEO'), editor = require('./editor'), tube = upload && require('../uploadYouTube');
  let youtube; if (upload) youtube = require('googleapis').google.youtube({ version: 'v3', auth: tube.getAuth() });
  const text = (s, l) => ({ title: s.title[l], lesson: s.lesson[l], scenes: s.lines.map(v => v[l]), audience: 'kids' });
  // The words of a video. They are written, checked by rule and by a second reader, and written again if something is wrong.
  const invite = (m, l) => { const cta = seo.APP_CTA[NAMES[l]], rest = m.description.split(cta).join('').trim().split('\n\n'); rest.splice(1, 0, cta); return seo.rightWords({ ...m, description: rest.join('\n\n').replace(/\n{3,}/g, '\n\n') }, l); };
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
  const read = (f, or) => { try { return JSON.parse(fs.readFileSync(path.join(TOLD, f), 'utf-8')); } catch (e) { return or; } }, write = (f, v) => { fs.mkdirSync(TOLD, { recursive: true }); fs.writeFileSync(path.join(TOLD, f), JSON.stringify(v, null, 1)); };
  const stories = () => (fs.existsSync(TOLD) ? fs.readdirSync(TOLD).filter(f => /^\d+\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(TOLD, f), 'utf-8'))).sort((a, b) => a.n - b.n) : []);
  const built = l => { const t = (read('trend.json', {}).titles || {})[l]; return t ? `How titles are built that many families open now (only the way, never the words): ${t}\n` : ''; };
  const noteFor = (s, l, style, films, now) => `How to write the title: ${learn.STYLES[style]}\n${s.hook && s.hook[l] ? `The open question of this film: ${s.hook[l]}\n` : ''}${learn.titles(films, now, l)}\n${built(l)}The first sentence of the description says in plain words what the film is about, as a parent would search for it.`;
  const filmWords = (s, l, style, films, now) => worded(s, l, note => seo.makeSEO(text(s, l), NAMES[l], note), () => { const m = seo.finish(text(s, l), NAMES[l], {}); return { ...m, description: seo.appendAppCTA(m.description, NAMES[l]) }; }, { earlier: films.filter(v => v.lang === l && !v.short && !(v.mark && v.mark.n === s.n)).slice(0, 150).map(v => v.title), note: noteFor(s, l, style, films, now) });
  const say1 = console.log, json = async prompt => JSON.parse(((await free.any([...free.WRITERS, ...free.GENERAL], { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } })).text || '').replace(/```json|```/g, '').trim());
  const askAgain = async s => {
    try {
      const { hook } = await json(`This question stands on the picture of a children's film: "${s.hook.en}"\nThe film:\n${s.lines.map(v => v.en).join('\n')}\nIs every word of the question still true for this film (colours, names, things)? Return JSON {"hook": the same question if it is right, or the corrected one, at most 8 words, ending with ?}. Do not give the answer away.`);
      if (hook && hook !== s.hook.en && /\?$/.test(hook.trim()) && hook.split(/\s+/).length <= 10) { say1(`   question: ${s.hook.en} → ${hook}`); s.hook = { en: hook.trim() }; }
    } catch (e) { if (e.stop && !e.daily) throw e; say1(`   question not looked at: ${e.message.slice(0, 80)}`); }
  };
  return {
    now: () => Date.now(), ...words, learns: true, lookOnly: process.env.KIRDAAR_LOOK_ONLY === 'yes', HOOKS: require('./makeAnimated').HOOKS,
    done: day => write('done.json', { day }),
    report: v => fs.writeFileSync(path.join(TOLD, 'learned.md'), v),
    // A new title and text for a film few people opened. Everything else of the video stays as it is.
    renew: async (s, l, id, style, films) => {
      const was = (await youtube.videos.list({ part: ['snippet'], id: [id] }, { timeout: 30000 })).data.items[0]; if (!was || !queue.markOf(was.snippet.description)) return '';
      const m = await filmWords(s, l, style, films, Date.now()); if (m.title === was.snippet.title) return ''; m.description = await withMore(m.description, l);
      await youtube.videos.update({ part: ['snippet'], requestBody: { id, snippet: { title: m.title.slice(0, 95), description: `${m.description}\n\n${queue.mark(s.n, l)}`.slice(0, 4900), tags: (m.tags || []).slice(0, 30), categoryId: was.snippet.categoryId, defaultLanguage: l, defaultAudioLanguage: l } } }, { timeout: 30000 }); return m.title;
    },
    ready: async () => { if (!process.env.GEMINI_FREE_KEY) throw new Error('GEMINI_FREE_KEY is missing'); if (upload) await tube.verifyCorrectChannel(youtube); },
    told: () => stories(),
    keep: s => { fs.mkdirSync(TOLD, { recursive: true }); fs.writeFileSync(path.join(TOLD, `${s.n}.json`), JSON.stringify(s, null, 1)); },
    draft: () => { const f = path.join(TOLD, 'draft.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : null; },
    keepDraft: v => { const f = path.join(TOLD, 'draft.json'); fs.mkdirSync(TOLD, { recursive: true }); if (v) fs.writeFileSync(f, JSON.stringify(v, null, 1)); else fs.rmSync(f, { force: true }); },
    // the content editor: first the drawn story, later the finished film. The question on the picture must still be true after his work.
    edit: async s => { const n = await editor.pictures(s, sheets); if (n && s.hook && s.hook.en) await askAgain(s); return n; },
    // Films that turned out faulty while they still waited (told/redo.json): taken back, never deleted, and made again.
    redo: async () => {
      const list = read('redo.json', []), out = [];
      while (list.length) {
        const { n, lang } = list[0], f = path.join(TOLD, `${n}.json`), s = JSON.parse(fs.readFileSync(f, 'utf-8')), was = (s.sent || {})[lang];
        if (was) {
          for (const id of [was.id, was.short].filter(Boolean)) {
            const v = (await youtube.videos.list({ part: ['snippet', 'status'], id: [id] }, { timeout: 30000 })).data.items[0]; if (!v || v.status.privacyStatus === 'public') continue;
            const { title, categoryId, tags, defaultLanguage, defaultAudioLanguage } = v.snippet; await youtube.videos.update({ part: ['snippet', 'status'], requestBody: { id, snippet: { title, categoryId, tags, defaultLanguage, defaultAudioLanguage, description: v.snippet.description.replace(/Kirdaar story (\d+ · \w+(?: short)?)\s*$/, 'Taken back: $1') }, status: { privacyStatus: 'private', selfDeclaredMadeForKids: true } } }, { timeout: 30000 });
          }
          delete s.sent[lang]; s.back = [...(s.back || []), { lang, ...was }]; fs.writeFileSync(f, JSON.stringify(s, null, 1)); out.push(`story ${n} ${lang}`);
        }
        list.shift(); write('redo.json', list);
      }
      return out;
    },
    move: async (v, when) => { await youtube.videos.update({ part: ['status'], requestBody: { id: v.id, status: { privacyStatus: 'private', publishAt: when, selfDeclaredMadeForKids: true } } }, { timeout: 30000 }); },
    trend: () => read('trend.json', null),
    study: async (told, films, now) => { const t = await market.study({ look: () => market.look(youtube, learn.lead(films, now), now), ask: json, judge: words.judge }, read('trend.json', null), told.map(s => s.topic), now); if (t) write('trend.json', t); return t; },
    // Minutes watched, if the channel's login may read them. Without that permission everything goes on with views.
    watch: async (films, now) => {
      const day = t => new Date(t).toISOString().slice(0, 10), an = require('googleapis').google.youtubeAnalytics({ version: 'v2', auth: tube.getAuth() }), get = async q => (await an.reports.query({ ids: 'channel==MINE', endDate: day(now), ...q }, { timeout: 30000 })).data.rows || [];
      try {
        const year = (await get({ startDate: day(now - 365 * 864e5), metrics: 'estimatedMinutesWatched,averageViewDuration' }))[0] || [0, 0], each = Object.fromEntries((await get({ startDate: day(now - 28 * 864e5), metrics: 'estimatedMinutesWatched', dimensions: 'video', sort: '-estimatedMinutesWatched', maxResults: 200 })).map(r => [r[0], r[1]]));
        for (const v of films) if (v.views >= 0) v.minutes = each[v.id] || 0; return { hours: year[0] / 60, seconds: year[1] };
      } catch (e) { say1(`   watch time cannot be read: ${e.message.slice(0, 100)}`); return null; }
    },
    // A film that stayed private by mistake is made public, as it was planned.
    heal: async v => {
      const now = (await youtube.videos.list({ part: ['snippet'], id: [v.id] }, { timeout: 30000 })).data.items[0];
      if (!now || !queue.markOf(now.snippet.description) || !queue.kept([v], stories()).length || !stories().some(s => Object.values(s.sent || {}).some(w => w.id === v.id || w.short === v.id))) throw new Error('it is not one of the films we sent, so it stays private');
      await youtube.videos.update({ part: ['status'], requestBody: { id: v.id, status: { privacyStatus: 'public', selfDeclaredMadeForKids: true } } }, { timeout: 30000 }); },
    days: v => (v ? write('views.json', v) : read('views.json', {})),
    today: text => { fs.writeFileSync(path.join(TOLD, 'today.md'), text); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text); },
    // Films from before this system: the title stays, the words families search for, hashtags and links are added. No AI, once for each film.
    polish: async (films, now) => {
      const done = read('polished.json', []), { detectLang, isKidsStory } = require('../syncVideos'), left = films.filter(v => !v.mark && !v.long && !v.short && v.views >= 0 && v.views < 100 && now - new Date(v.at) > 3 * 864e5 && !done.includes(v.id) && isKidsStory({ x: v })).slice(0, 6); let n = 0;
      for (const v of left) {
        const l = detectLang(v.title), was = (await youtube.videos.list({ part: ['snippet'], id: [v.id] }, { timeout: 30000 })).data.items[0]; if (!was) continue;
        const m = polished(was.snippet, l, NAMES[l]); m.description = await withMore(m.description, l);
        await youtube.videos.update({ part: ['snippet'], requestBody: { id: v.id, snippet: { title: m.title, description: m.description.slice(0, 4900), tags: m.tags.slice(0, 30), categoryId: was.snippet.categoryId, defaultLanguage: l, defaultAudioLanguage: l } } }, { timeout: 30000 }); done.push(v.id); write('polished.json', done); n++;
      }
      return n;
    },
    // Once a week: one long film out of the newest stories of the language that does best.
    keepFilm: (s, l, f) => long.keepFilm(s, l, f, f.times),
    longFilm: async (films, now) => {
      const l = learn.lead(films, now), done = read('long.json', []), pick = long.choose(long.keptFilms(), done, films, l, now); if (!pick) return '';
      fs.mkdirSync(OUT, { recursive: true }); const n = done.length + 1, file = path.join(OUT, `kirdaar-long-${n}-${l}.mp4`), seconds = await long.join(pick.list, file, require('ffmpeg-static')); checkFilm(file, seconds * 0.97);
      const at = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1, 8)).toISOString(), title = long.titleOf(l, pick.list, seconds);
      const text = [long.ABOUT[l](pick.list.length), seo.APP_CTA[NAMES[l]], long.chapters(pick.list), seo.HASHTAGS[NAMES[l]].join(' '), seo.MADE[NAMES[l]]].join('\n\n');
      const id = await tube.uploadOne(youtube, l, file, pick.list[0].thumb, { title, description: `${await withMore(text, l)}\n\n${long.markLong(n, l)}`, tags: seo.KEYWORDS[NAMES[l]] }, 'kids', at);
      write('long.json', [...done, { n, lang: l, id, at, fresh: pick.fresh, all: pick.list.map(k => k.n), title }]); fs.rmSync(file, { force: true });
      try { await tube.addToPlaylist(youtube, await listOf(l), id); } catch (e) { say1(`   ⚠️ playlist: ${e.message.slice(0, 80)}`); } return title;
    }, approve: (s, l, f) => editor.approve(s, l, f),
    films: async () => (upload ? queue.kept(await queue.films(youtube), stories()) : []),
    film: async (s, l) => {
      fs.mkdirSync(OUT, { recursive: true }); const f = { film: path.join(OUT, `kirdaar-${s.n}-${l}.mp4`), short: path.join(OUT, `kirdaar-${s.n}-${l}-short.mp4`), thumb: path.join(OUT, `kirdaar-${s.n}-${l}.png`) };
      await makeStory(s, l, f); checkFilm(f.film, s.lines.length * 2); checkFilm(f.short, 15, '1080x1920');
      try { await check.whole(s, l, f); console.log(`   the whole film and its short were listened to and read: right`); } catch (e) { if (e.heard) doubt(s, l, e.lines); throw e; } return f;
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

// The words of a film from before this system, put in order.
function polished(snippet, l, name) {
  const seo = require('../generateSEO'), cta = seo.APP_CTA[name], old = String(snippet.description || '').split(seo.MADE[name]).join('').split('\n').filter(r => !r.includes(seo.APP_URL)).join('\n');
  const m = seo.finish({ title: snippet.title, lesson: '', audience: 'kids' }, name, { title: snippet.title.replace(/\s*\|\s*(Kirdaar Bedtime Stories|Kirdaar)\s*$/i, ''), description: old.trim() || snippet.title, tags: snippet.tags || [] }), rest = m.description.split('\n\n'); rest.splice(1, 0, cta);
  return seo.rightWords({ ...m, description: rest.join('\n\n') }, l);
}

// The first film that is not made yet: story by story, language by language.
// A story that could not be finished rests for two days, so that it never holds up the ones behind it.
const rests = (s, now) => (s.failed || []).some(t => now - t < 1.5 * 864e5);
function nextFilm(told, films, now = 0) {
  for (const s of told) if (!s.refused && !rests(s, now)) for (const l of ORDER) if (!(s.sent && s.sent[l]) && !films.some(v => v.mark && v.mark.n === s.n && v.mark.lang === l && !v.mark.short)) return [s, l];
  return null;
}

async function run(d, upload, say = console.log) {
  await d.ready(); const begun = d.now(), fresh = [], tried = []; let trend = d.trend ? d.trend() : null, made = 0, refused = 0, missed = 0, spentAll = false;
  // YouTube may need some minutes before it lists what was just sent.
  const all = async () => { const seen = await d.films(); return [...seen, ...fresh.filter(v => !seen.some(q => q.id === v.id))]; };
  if (upload && d.redo) { const back = await d.redo(); if (back.length) say(`↩️ Taken back and made again: ${back.join(', ')}`); }
  // What do families watch now? Known before the next story is chosen; if it cannot be found out, yesterday's knowledge stays.
  if (upload && d.study) try { trend = await d.study(d.told(), await all(), d.now()) || trend; say(`🔭 ${((trend || {}).topics || []).length} topics from what families watch now`); } catch (e) { say(`   nothing new from YouTube today: ${e.message.slice(0, 120)}`); }
  for (; !d.lookOnly;) {
    const films = await all(), why = upload && queue.rival(films, d.now()); if (why) throw new Error(`Nothing was made: ${why}`);
    if (upload && queue.waiting(films, d.now()) >= STOCK) { say(`${STOCK} films are waiting. Enough for now.`); spentAll = true; break; }
    if (made && (!upload || d.now() - begun > MINUTES * 6e4)) break;
    // GitHub stops the whole job after 140 minutes, in the middle of an upload if need be. One more try takes up to 30.
    if (upload && d.now() - begun > LAST * 6e4) { say('No time is left for another film today; the next start goes on from here.'); break; }
    let on = null, sending = false;
    try {
      const told = d.told(); const first = d.learns ? learn.lead(films, d.now()) : ORDER[0]; let work = d.learns ? learn.nextWork(told, films, d.now(), first, rests) : nextFilm(told, films, d.now());
      if (!work) {
        const n = (told.length ? told[told.length - 1].n : 0) + 1, seen = told.slice(-40).map(s => [s.title.en, (s.lines[0] || {}).en, (s.lines[0] || {}).place, Object.entries(s.lines.reduce((a, v) => ({ ...a, [v.place]: (a[v.place] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0][0]].join(' | ')), draft = d.draft() || {}; const turn = Math.floor(d.now() / 864e5);
        // A topic not told lately. The day chooses it, so one that gave no good story today is not tried again tomorrow.
        const lately = told.slice(-Math.floor(d.TOPICS.length * 0.7)).map(s => s.topic), left = d.TOPICS.filter(t => !lately.includes(t)), plan = d.learns ? learn.nextStory(told, films, d.now(), d, turn, tried, trend) : { topic: left[(turn + tried.length) % left.length], turn }, topic = draft.topic || plan.topic; tried.push(topic);
        const part = /^again: /.test(topic) && told.find(q => topic.includes(`"${q.title.en}"`)), from = ((trend || {}).topics || []).some(t => t.topic === topic) ? 'watched' : '';
        const s = { n, topic, turn: draft.turn || plan.turn, ...(part ? { of: part.n } : {}), ...(from ? { from } : {}), ...await d.write(topic, seen, draft.turn || plan.turn, draft, d.keepDraft, d.learns ? [learn.liking(told, films, d.now()), (trend || {}).subjects ? `What families like to watch now: ${trend.subjects}` : ''].filter(Boolean).join('\n') : '') }; if (part) learn.sameLook(s, part); d.keep(s); d.keepDraft(null); say(`📖 Story ${n}: ${s.title.en}`); work = [s, first];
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
        if (d.keepFilm) try { d.keepFilm(s, l, files); } catch (e) { say(`   not kept for the long film: ${e.message.slice(0, 100)}`); }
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
      say(`⏸️ ${e.message}. Everything so far is kept; it goes on tomorrow.`); spentAll = !e.busy; break;
    }
  }
  if (!upload) return;
  // The day is done when films were made or the free amount is used up. Until then the later starts of the day try again.
  // It is the day on which the work began, also when it ends after 8:00; otherwise the next night would do nothing.
  if (d.done && (made || spentAll)) d.done(new Date(begun - 8 * 36e5).toISOString().slice(0, 10));
  // Never an empty day: if nothing comes out next, a later film comes forward and the new ones fill its place.
  if (d.move) try {
    const seen = await all(), q = queue.forward(seen, d.now(), learn.lead(seen, d.now()));
    if (q) { for (const v of [q.film, q.short].filter(Boolean)) await d.move(v, q.at); const s = d.told().find(t => t.n === q.film.mark.n); if (s && s.sent && s.sent[q.film.mark.lang]) { s.sent[q.film.mark.lang].at = q.at; d.keep(s); } say(`⏩ "${q.film.title}" comes out earlier, ${q.at}`); }
  } catch (e) { say(`   no film brought forward: ${e.message.slice(0, 120)}`); }
  // One long film a week, better words for old films, and the look at yesterday. None of them can stop the films.
  if (d.longFilm) try { const t = await d.longFilm(await all(), d.now()); if (t) say(`🎞️ Long film: ${t}`); } catch (e) { say(`   no long film today: ${e.message.slice(0, 200)}`); }
  if (d.polish) try { const n = await d.polish(await all(), d.now()); if (n) say(`🪄 ${n} old films have better search words`); } catch (e) { say(`   old films not changed: ${e.message.slice(0, 120)}`); }
  let seenNow = null, watch = null, wrong = [];
  if (d.today) try { seenNow = await all(); watch = await d.watch(seenNow, d.now()); } catch (e) { say(`   ${e.message.slice(0, 120)}`); }
  if (d.today && seenNow) try {
    const mended = [];
    for (const t of market.troubles(seenNow, d.now())) if (t.what === 'hidden') try { await d.heal(seenNow.find(v => v.id === t.id)); mended.push(`${t.text}: made public now`); } catch (e) { wrong.push(`${t.text}, and it could not be mended: ${e.message.slice(0, 80)}`); } else wrong.push(t.text);
    const days = market.remember(d.days(), seenNow, d.now()); d.days(days);
    const next = seenNow.filter(v => v.mark && !v.short && !v.mark.short && new Date(v.at) > d.now()).sort((a, b) => new Date(a.at) - new Date(b.at))[0];
    d.today(market.today({ films: seenNow, days, now: d.now(), lead: learn.lead(seenNow, d.now()), watch, trend, wrong, mended, next })); say(`🩺 ${wrong.length ? wrong.join('; ') : 'Every film of the last days is out as planned'}`);
  } catch (e) { say(`   no look at yesterday: ${e.message.slice(0, 120)}`); }
  // What people watched decides what comes next. If this fails, the films go on without it.
  if (d.learns) try {
    const told = d.told(), seen = seenNow || await all(), weak = learn.weakest(told, seen, d.now());
    if (weak) { const { s, lang, v, film } = weak, style = learn.style(told.filter(q => q !== s), seen, d.now(), lang), title = await d.renew(s, lang, v.id, style, seen); v.again = { at: new Date(d.now()).toISOString(), views: film.views, from: film.title, title: title || film.title }; d.keep(s); if (title) say(`✏️ New title for a film few people opened: ${film.title} → ${title}`); }
    d.report(learn.report(d.told(), seen, d.now(), d));
  } catch (e) { say(`   nothing learned today: ${e.message}`); }
  // An early warning by email, long before the channel runs dry.
  const films = await all(), left = queue.waiting(films, d.now()); say(`${made} made now, ${left} waiting.`);
  if (wrong.length) throw new Error(`Please look: ${wrong.join('; ')}`);
  if (!left) throw new Error('No film is waiting: tomorrow would stay empty. The next run tries again');
  // Not in the first days, while the stock is still being built, and not when a film was made: one a day is enough.
  if (!made && left < LOW && films.filter(v => v.mark && !v.mark.short).length > STOCK) throw new Error(`Only ${left} films are waiting. Please look at the last runs`);
}
module.exports = { run, nextFilm, polished, ORDER };
if (require.main === module) { const up = process.argv.includes('--upload'); run(real(up), up).then(() => console.log('Requests used:', free.used)).catch(e => { console.log('Requests used:', free.used); console.error('❌', e.message); process.exit(1); }); }
