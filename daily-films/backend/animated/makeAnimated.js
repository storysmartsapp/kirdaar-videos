// backend/animated/makeAnimated.js
// Turns a story file into an animated video with separate character voices.
//   node animated/makeAnimated.js animated/stories/little-umbrella.json ur [outDir]
// makes <id>-ur.mp4, a short upright <id>-ur-short.mp4 and <id>-ur-thumb.png.
// What a story may contain is listed in world.js (WORDS).
// Voices are Gemini's (free plan, see free.js), drawing is done in the browser,
// and music and sounds made here from scratch (so no copyright claims).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, spawn } = require('child_process');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
const { call, spent, GENERAL, EARS } = require('./free');

const FPS = 24, RATE = 44100, PAUSE = 0.45, START = 0.9, OUTRO = 4.2;
// Gemini's acting voices: a voice for each kind of character, and how it should be played.
// The founder chose these by ear for Urdu. Never stretch or pitch them: that sounded broken.
const SPOKEN = { en: 'clear, simple English', ur: 'natural Pakistani Urdu', ar: 'clear Modern Standard Arabic', hi: 'natural, simple Hindi' };
const VOICES = {
  narrator: ['Aoede', 'a warm storyteller telling a bedtime story to small children, not too slow'], girl: ['Leda', 'a lively six year old girl'], boy: ['Puck', 'a cheerful seven year old boy'], baby: ['Leda', 'a tiny three year old child'],
  mother: ['Sulafat', 'a loving mother talking to her child'], teacher: ['Kore', 'a kind school teacher'], grandma: ['Gacrux', 'a gentle old grandmother'], father: ['Achird', 'a kind, calm father'], grandpa: ['Algieba', 'a gentle old grandfather with a smile in his voice'],
  cat: ['Leda', 'a small playful kitten in a cartoon'], rabbit: ['Zephyr', 'a small shy rabbit in a cartoon'], bird: ['Zephyr', 'a small cheerful bird in a cartoon'], zoya: ['Leda', 'a lively six year old girl'], noor: ['Zephyr', 'a tiny friendly spirit of light'], moon: ['Algieba', 'a gentle, shy moon'],
};
const FEEL = { happy: 'happy', sad: 'sad', angry: 'cross', scared: 'a little scared', surprised: 'surprised', calm: 'calm' };
const FONTS = { en: 'Baloo2-Bold.ttf', hi: 'NotoSansDevanagari-Bold.ttf', ar: 'NotoNaskhArabic-Bold.ttf', ur: 'NotoNastaliqUrdu-Bold.ttf' };
const MORE = { en: 'See the full story on Kirdaar!', ur: 'پوری کہانی کردار پر دیکھیں!', ar: 'شاهد القصة كاملة على قناة كردار!', hi: 'पूरी कहानी किरदार पर देखें!' };
const BYE = { en: 'A new video every day. Subscribe!', ur: 'ہر روز نئی ویڈیو۔ سبسکرائب کریں!', ar: 'فيديو جديد كل يوم. اشترك معنا!', hi: 'हर दिन नया वीडियो। सब्सक्राइब करें!' };
// The hook at the end of every film and short: the real app being played on a phone, and one friendly line. It names mum and dad,
// because YouTube does not allow children's videos to push children to get something. The recordings are kept in animated/invite/,
// so each is made only once; as long as one is missing the words are only shown.
const APP = { en: 'Free on Google Play', ur: 'گوگل پلے پر مفت', ar: 'مجانًا على جوجل بلاي', hi: 'गूगल प्ले पर मुफ़्त' };
const FORYOU = { en: 'Play and learn with Kirdaar!', ur: 'کردار کے ساتھ کھیلیں اور سیکھیں!', ar: 'العب وتعلّم مع كردار!', hi: 'किरदार के साथ खेलो और सीखो!' };
const INVITE = {
  en: 'This app is for you! Play, and learn lots of new things. Get Kirdaar together with Mum or Dad.', ur: 'یہ ایپ آپ کے لیے ہے! کھیلیں، اور بہت کچھ سیکھیں۔ امی ابو کے ساتھ کردار ڈاؤن لوڈ کریں۔',
  ar: 'هذا التطبيق لك! العب، وتعلّم أشياء كثيرة. حمّل كردار مع ماما أو بابا.', hi: 'यह ऐप आपके लिए है! खेलो, और बहुत कुछ सीखो। मम्मी पापा के साथ किरदार डाउनलोड करो।',
};
const HOOKS = ['paint', 'balloon', 'monster']; // animated/invite/<name>.jpg: 72 pictures of the app, 12 a second
// On 28 December 2026 the Urdu one was said three times in a row, 19 seconds instead of 6.
const once = (lang, pcm) => loudFor(pcm) <= 0.5 + INVITE[lang].length / 12;
const invitation = async lang => {
  const f = path.join(__dirname, 'invite', `${lang}.pcm`); if (fs.existsSync(f) && !once(lang, fs.readFileSync(f))) fs.rmSync(f);
  if (!fs.existsSync(f)) try { const [made] = await speakAll([{ text: INVITE[lang], voice: VOICES.narrator, mood: 'happy' }], lang); if (!once(lang, fs.readFileSync(made))) { fs.rmSync(made); fs.rmSync(made.replace(/\.pcm$/, '.sure'), { force: true }); throw new Error('it is said more than once'); } fs.copyFileSync(made, f); } catch (e) { console.log(`   the invitation is only shown today: ${e.message.slice(0, 80)}`); return null; }
  return decode(f);
};
const SHORT = [24, 55]; // the upright teaser stops somewhere between these seconds of the story

let ffmpeg = 'ffmpeg';
try { const p = require('ffmpeg-static'); if (p && fs.existsSync(p)) ffmpeg = p; } catch (e) { /* use the system one */ }

// How much of the text was really said (0 to 1), whatever its vowel marks or commas.
const plain = t => t.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '').replace(/ي|ى/g, 'ی').replace(/ك/g, 'ک').replace(/[هۃة]/g, 'ہ').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
// Noises (beep, moo, quack) have no fixed spelling, so letters that sound the same count as the same.
const sound = t => plain(t).replace(/[ںंँ]/g, '').replace(/ق/g, 'ک').replace(/[صث]/g, 'س').replace(/[ذضظ]/g, 'ز').replace(/ط/g, 'ت').replace(/ح/g, 'ہ').replace(/[ेैिी]/g, 'ी').replace(/[ोौुू]/g, 'ू').replace(/(.)\1+/gu, '$1');
const alike = (a, b) => { const v = Math.max(near(plain(a), plain(b)), near(sound(a), sound(b)) * 0.95); return whole(a, b) ? v : Math.min(v, 0.75); };
// A line that was cut off still looks mostly right, so its first and last letters are looked at by themselves.
// The voice sometimes says its own notes aloud. "Long pause" was heard in the first Urdu films (27 December 2026), so
// it is looked for in all four alphabets, and a recording that has it is never used.
const NOTES = /\blong\W*pau[sz]|\bpau[sz]e\b|notes for the actor|speak only|not spoken|director.?s notes|\btranscript\b|\bbrackets?\b|completely silent|correct pronunciation|بریکٹ|بریکیٹ|براکيت|براكيت|ब्रैकेट|ब्रेकेट|(لانگ|لونگ|لونج|لونغ|لونق|لونك|لون)\s*(پ|ب)\S{0,4}(ز|س|ض)|(लॉ|लो|लौ|ला|लां)(न्|ं|ॉन्)?ग?\s*प(ॉ|ौ|ो|ा|ाउ|ॉउ)[ज़सज]/iu;
// "Happy." and "Calm." were heard between two lines on 30 December 2026: the feeling of a line, said aloud. As a sentence of its own,
// at the beginning or the end, such a word is a note, unless the line itself has it.
const MOODS = 'happy|sad|cross|a little scared|surprised|calm|warm|gentle|ہیپی|ہیپّی|हैप्पी|هابي', MOOD = new RegExp(`^\\W*(${MOODS})\\s*[\\].!:)…۔।]|[.!?…۔।\\[(]\\s*(${MOODS})[^\\p{L}]*$|^\\W*(${MOODS})\\W*$`, 'iu');
const stray = (heard, text = '') => { const h = String(heard).normalize('NFC'), t = String(text).normalize('NFC'), m = MOOD.exec(h); return NOTES.test(h) && !NOTES.test(t) || !!m && !new RegExp(`(^|[^\\p{L}])(${m[1] || m[2] || m[3]})($|[^\\p{L}])`, 'iu').test(t); };
function whole(a, b) { a = sound(a); b = sound(b); const n = Math.min(6, a.length); return near(a.slice(0, n), b.slice(0, n)) >= 0.5 && near(a.slice(-n), b.slice(-n)) >= 0.5; }
function near(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return 1 - row[b.length] / Math.max(a.length, b.length, 1);
}

// The free plan allows about 10 recordings a day, and one film has 46 lines. So up to 16 lines of
// one voice are recorded together, cut apart at the pauses, and each one is listened back to.
// Good lines are kept in output/voices: a film that is not finished today goes on from there tomorrow.
const VOICE_MODEL = process.env.KIRDAAR_VOICE_MODEL || 'gemini-3.8-flash-tts', TOGETHER = +process.env.KIRDAAR_TOGETHER || 16;
const asked = ({ text, voice: [, role], mood }, lang) => `Speak in ${SPOKEN[lang]}, with clear correct pronunciation, as ${role}${mood ? `, feeling ${mood}` : ''}: ${text}`;
const keptAt = (item, lang) => path.join(__dirname, '..', 'output', 'voices', `${require('crypto').createHash('sha1').update((/2\.5-flash/.test(VOICE_MODEL) ? '' : VOICE_MODEL) + item.voice[0] + asked(item, lang)).digest('hex')}.pcm`);
// The same voices also exist in a smaller model with a free amount of its own. It says what is left of a film
// when the best one is used up for today, so that a day never passes without a film because of a few lines.
const SPARE_VOICE = 'gemini-3.8-flash-lite-tts'; // it gets the lines without their feelings in brackets, which it might read aloud
const record = async (text, name, model = VOICE_MODEL) => { const d = (await call(model, { contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: name } } } } }).catch(e => { if (model === SPARE_VOICE || !e.daily) throw e; console.log('   the rest is said by the spare voice model'); return { spare: true }; })); if (d.spare) return record(text.replace(/^\[[^\]\n]*\] /gm, ''), name, SPARE_VOICE); return d.inlineData && Buffer.from(d.inlineData.data, 'base64'); };

// The listener made for this comes first. One film needs up to 400 answers, so when the free amount of one is used up, the next takes over.
async function listen(models, body) {
  let last; for (const m of models) { if (spent.has(m)) { last = last || Object.assign(new Error(`Today's free amount of ${m} is used up`), { daily: true, stop: true }); continue; } try { return await call(m, body, { tries: 4 }); } catch (e) { last = e; } }
  throw last;
}
const wavOf = pcm => execFileSync(ffmpeg, ['-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', '-', '-f', 'wav', '-'], { input: pcm, maxBuffer: 1 << 28 }).toString('base64');
const HOW = { en: 'The speaker speaks English.', ur: 'The speaker speaks Pakistani Urdu; write it in Urdu (Arabic letters), as in an Urdu newspaper. Borrowed English words too: پلیز، ٹیم، کار.', ar: 'The speaker speaks Arabic; write it in Arabic letters.', hi: 'The speaker speaks Hindi; write it in Devanagari. Borrowed English words too: प्लीज़, टीम, कार.' };
const WRONG = { en: /(?!\p{Script=Latin})\p{L}/u, ur: /(?!\p{Script=Arabic})\p{L}/u, ar: /(?!\p{Script=Arabic})\p{L}/u, hi: /(?!\p{Script=Devanagari})\p{L}/u };
// Eight recordings in one question. A film has over a hundred pieces, and one question for each used up the free
// amounts of a whole day. Nothing is taken on trust: a line that does not fit its text is heard again by itself.
const AT_ONCE = 8;
async function hearMany(pcms, lang, models = GENERAL) {
  const parts = pcms.flatMap((p, i) => [{ text: `Recording ${i + 1}:` }, { inlineData: { mimeType: 'audio/wav', data: wavOf(p) } }]);
  const got = JSON.parse((await listen(models, { contents: [{ parts: [...parts, { text: `Write down what is said in each of these ${pcms.length} recordings, each by itself, also when it sounds odd, wrong or cut off; never complete or correct it. ${HOW[lang]} Return exactly ${pcms.length} texts in the same order; an empty text if nothing is said.` }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: { type: 'ARRAY', items: { type: 'STRING' } } } })).text || '');
  if (!Array.isArray(got) || got.length !== pcms.length) throw new Error('not one text for each recording');
  return got.map(t => String(t).trim());
}
async function hear(pcm, lang, careful) {
  // Letters of another script say nothing about the voice, only about the listener, so it is asked again.
  const wav = wavOf(pcm), how = HOW[lang], wrong = WRONG[lang]; let said = '';
  for (let go = 1; go <= 3; go++) { const more = (await listen(careful || go > 1 || lang === 'ur' ? GENERAL : EARS, { contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: wav } }, { text: `Write down everything that is said, from the first second to the last, also when it sounds odd or wrong. ${how} If whole sentences are spoken in another language, such as instructions in English, write them down too, as they are. Only the words.` }] }], generationConfig: { temperature: go === 1 ? 0 : 0.6 } }).catch(e => { if (go === 1) throw e; return null; })); if (!more) break; said = more.text || ''; if (said && (!wrong.test(said) || /pause/i.test(said) || stray(said))) break; }
  return said.trim();
}

// Cuts a recording at every pause. An actor also pauses inside a line, so these are pieces, not lines yet.
function pieces(pcm, most) {
  const a = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))), W = 480, n = Math.floor(a.length / W), loud = Array.from({ length: n }, (_, i) => { let sum = 0; for (let k = 0; k < W; k++) sum += a[i * W + k] ** 2; return Math.sqrt(sum / W) >= 200; });
  for (let least = 15; ; least += 5) {
    const at = [0]; let from = -1;
    for (let i = 0; i < n; i++) { if (!loud[i]) { if (from < 0) from = i; } else { if (from > 0 && i - from >= least) at.push(Math.round((from + i) / 2)); from = -1; } }
    at.push(n); if (at.length - 1 > most && least < 60) continue;
    // a click or a breath is not a piece
    return at.slice(1).map((end, i) => [at[i], end]).filter(([p, q]) => loud.slice(p, q).filter(Boolean).length >= 6).map(([p, q]) => Buffer.from(a.slice(p * W, q * W).buffer));
  }
}
// Joins the pieces to lines, in order, in the way that fits the written words best: for each line [first, last], or nothing.
function fit(heard, lines) {
  const n = heard.length, m = lines.length, best = Array.from({ length: n + 1 }, () => Array(m + 1).fill(null)); best[0][0] = { v: 0 };
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const b = best[i][j]; if (!b) continue; const better = (x, y, v, line) => { if (!best[x][y] || best[x][y].v < v) best[x][y] = { v, from: [i, j], line }; };
    if (i < n) better(i + 1, j, b.v - (stray(heard[i]) ? 0 : 0.1), null); // something that is not in the script, such as a sigh or a spoken "long pause"
    if (j < m) { better(i, j + 1, b.v - 0.5, null); for (let k = i + 1; k <= Math.min(n, i + 8) && !stray(heard.slice(i, k).join(' '), lines[j]); k++) better(k, j + 1, b.v + alike(lines[j], heard.slice(i, k).join(' ')), [i, k]); }
  }
  const out = Array(m).fill(null); let at = [n, m]; while (at[0] || at[1]) { const b = best[at[0]][at[1]]; if (b.line) out[at[1] - 1] = b.line; at = b.from; } return out;
}

// The voice once read its own instructions aloud before the line. Nobody needs that long for so few words.
const loudFor = pcm => { const a = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))); let loud = 0; for (let i = 0; i + 480 <= a.length; i += 480) { let sum = 0; for (let k = 0; k < 480; k++) sum += a[i + k] ** 2; if (Math.sqrt(sum / 480) > 200) loud++; } return loud * 0.02; }, tooLong = (text, pcm) => loudFor(pcm) > 2.5 + text.length / 6;

// A word that stands alone at the beginning or end of a recording: where could it be cut off? Both parts of every place are given.
function edges(pcm) {
  const a = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))), W = 480, n = Math.floor(a.length / W), loud = Array.from({ length: n }, (_, i) => { let sum = 0; for (let k = 0; k < W; k++) sum += a[i * W + k] ** 2; return Math.sqrt(sum / W) >= 200; }), all = loud.filter(Boolean).length, out = [];
  for (let i = 0, from = -1, before = 0; i < n; i++) {
    if (!loud[i]) { if (from < 0) from = i; continue; }
    if (from > 0 && before && i - from >= 9) { const at = ((from + i) >> 1) * W * 2; if (before <= 60) out.push({ side: 'start', at, rest: pcm.subarray(at), piece: pcm.subarray(0, at), loud: before }); if (all - before <= 60) out.push({ side: 'end', at, rest: pcm.subarray(0, at), piece: pcm.subarray(at), loud: all - before }); }
    from = -1; before++;
  }
  return [...out.filter(v => v.side === 'start').slice(0, 3), ...out.filter(v => v.side === 'end').slice(-3)];
}
// Does a piece not belong to its line? Both must be so: the rest alone says the whole line, and the piece is something else than the
// first or last words of it. A listener likes to fill in what is missing ("little brother" was cut off and still written down), so one
// answer alone is never enough. A breath or a click, for which nothing is written down, stays.
function foreign(text, piece, rest, side) {
  const w = text.split(/\s+/).filter(v => plain(v)), some = k => (side === 'start' ? w.slice(0, k) : w.slice(-k)).join(' '), v = k => near(sound((side === 'start' ? w.slice(k) : w.slice(0, w.length - k)).join(' ')), sound(rest)), full = v(0), p = sound(piece || '');
  if (piece !== null && (p.length < 2 || w.some((_, i) => i < 6 && near(sound(some(i + 1)), p) >= 0.5))) return false; // null: not listened to yet
  return full >= 0.8 && [1, 2, 3].filter(k => k < w.length).every(k => v(k) < full);
}

// The pitch of a voice in Hz. A sleepy child once came out as a grown man.
function pitch(pcm) {
  const a = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))), d = new Float32Array(Math.floor(a.length / 3)), W = 400, found = [];
  for (let i = 0; i < d.length; i++) d[i] = (a[3 * i] + a[3 * i + 1] + a[3 * i + 2]) / 3;
  for (let i = 0; i + W + 130 < d.length; i += 160) {
    let e = 0; for (let k = 0; k < W; k++) e += d[i + k] ** 2; if (Math.sqrt(e / W) < 400) continue;
    const c = []; let top = 0; for (let L = 18; L <= 115; L++) { let x = 0, y = 0; for (let k = 0; k < W; k++) { x += d[i + k] * d[i + k + L]; y += d[i + k + L] ** 2; } c[L] = x / Math.sqrt(e * y + 1); if (c[L] > top) top = c[L]; }
    if (top >= 0.6) for (let L = 19; L < 115; L++) if (c[L] > 0.9 * top && c[L] >= c[L - 1] && c[L] >= c[L + 1]) { found.push(8000 / L); break; }
  }
  return found.length < 8 ? 0 : found.sort((x, y) => x - y)[found.length >> 1];
}

const lift = (pcm, k) => execFileSync(ffmpeg, ['-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', '-', '-af', `asetrate=${Math.round(24000 * k)},aresample=24000,atempo=${(1 / k).toFixed(4)}`, '-f', 's16le', '-'], { input: pcm, maxBuffer: 1 << 28 });

// What the voice is asked to say. Its instructions stand apart, or it reads them aloud.
const script = (lines, lang) => `# Director's notes\nVoice: ${lines[0].voice[1]}\nLanguage: ${SPOKEN[lang]}, clear correct pronunciation\nTiming: be completely silent for two seconds after every line\n\n# Transcript\n\n${lines.map(v => `[${v.mood || 'warm'}] ${v.text}`).join('\n\n')}`;

async function speakAll(items, lang, again = 0) {
  fs.mkdirSync(path.join(__dirname, '..', 'output', 'voices'), { recursive: true });
  const missing = () => items.filter((v, i) => !fs.existsSync(keptAt(v, lang)) && items.findIndex(q => keptAt(q, lang) === keptAt(v, lang)) === i);
  // The best take so far of every line that is not good enough yet. It is kept, also for tomorrow.
  const note = k => k.replace(/\.pcm$/, '.maybe'), held = v => { const f = note(keptAt(v, lang)); try { return JSON.parse(fs.readFileSync(`${f}.json`, 'utf-8')); } catch (e) { return { score: -1 }; } };
  const settle = v => { const k = keptAt(v, lang), f = note(k), { score, heard } = held(v); if (score < 0.85) console.log(`   ⚠️ listen to this line (${score.toFixed(2)}): ${v.text}\n      heard: ${heard}`); fs.renameSync(`${f}.pcm`, k); fs.rmSync(edged(k), { force: true }); fs.rmSync(`${f}.json`); fs.writeFileSync(k.replace(/\.pcm$/, '.clean'), ''); };
  // The feeling of a line ("Happy.") or the first word of the next one ("Look.") once stood behind a pause at the end of a recording.
  // Both listeners had left it out, so every such lonely word is now found by its sound, and cut off when the line is complete without it.
  const edged = k => k.replace(/\.pcm$/, '.edge');
  const trimmed = async () => {
    const left = [...new Set(items.map(v => keptAt(v, lang)))].filter(k => !fs.existsSync(edged(k))), all = left.flatMap(k => edges(fs.readFileSync(k)).filter(v => v.loud >= 8).map(v => ({ ...v, k }))), text = k => items.find(v => keptAt(v, lang) === k).text;
    for (let i = 0; i < all.length; i += AT_ONCE) {
      const some = all.slice(i, i + AT_ONCE), said = await hearMany(some.map(v => v.rest), lang).catch(e => { if (e.stop && !e.daily) throw e; return null; });
      for (const [j, v] of some.entries()) v.said = said ? said[j] : await hear(v.rest, lang);
    }
    // Few are left now. Each of these short pieces is heard all alone: together, their words were given to the wrong ones.
    await Promise.all(all.filter(v => foreign(text(v.k), null, v.said, v.side)).map(async v => { v.word = await hear(v.piece, lang, true); }));
    for (const k of left) {
      const extra = all.filter(v => v.k === k && v.word && foreign(text(k), v.word, v.said, v.side)), start = Math.max(0, ...extra.filter(v => v.side === 'start').map(v => v.at)), pcm = fs.readFileSync(k), end = Math.min(pcm.length, ...extra.filter(v => v.side === 'end').map(v => v.at));
      if (extra.length && start < end) { fs.writeFileSync(k, pcm.subarray(start, end)); console.log(`   an extra word cut off ${[start && 'before', end < pcm.length && 'after'].filter(Boolean).join(' and ')}: ${text(k)}`); }
      fs.writeFileSync(edged(k), '');
    }
  };
  // What was heard is kept next to the recording: a film that stops halfway does not listen to it all again.
  const hearAll = async (cut, name) => {
    const left = cut.map((_, i) => i).filter(i => !fs.existsSync(name(i)));
    await Promise.all(Array.from({ length: Math.ceil(left.length / AT_ONCE) }, (_, i) => left.slice(i * AT_ONCE, (i + 1) * AT_ONCE)).map(async some => {
      let texts = null; try { texts = await hearMany(some.map(i => cut[i]), lang); } catch (e) { if (e.stop && !e.daily) throw e; }
      for (const [k, i] of some.entries()) fs.writeFileSync(name(i), texts && !WRONG[lang].test(texts[k]) ? texts[k] : await hear(cut[i], lang));
    }));
    return cut.map((_, i) => fs.readFileSync(name(i), 'utf-8'));
  };
  const rate = async (item, pcm, known) => {
    if (tooLong(item.text, pcm)) return console.log(`   far too long for: ${item.text}`);
    const heard = known && alike(item.text, known) >= 0.85 ? known : await hear(pcm, lang), score = alike(item.text, heard), f = note(keptAt(item, lang)); if (stray(heard, item.text)) return console.log(`   says its own notes, not used: ${heard}`);
    if (score > held(item).score) { fs.writeFileSync(`${f}.pcm`, pcm); fs.writeFileSync(`${f}.json`, JSON.stringify({ score, heard })); }
    if (score >= 0.85) settle(item);
  };
  // On 27 December 2026 a film said "Feeling as in the brackets" where a story line belonged: the listener had heard
  // eight recordings in one question and given one of them the words of its neighbour. So every line that is kept is heard
  // a second time, in another order and with other neighbours, and what does not fit is heard all alone.
  const sure = k => k.replace(/\.pcm$/, '.sure');
  const twice = async () => {
    const left = [...new Set(items.map(v => keptAt(v, lang)))].filter(k => fs.existsSync(k) && !fs.existsSync(sure(k))), step = Math.max(1, Math.ceil(left.length / AT_ONCE)), long = left.map(k => { const { text } = items.find(v => keptAt(v, lang) === k); return [k, loudFor(fs.readFileSync(k)), text.length]; }), pace = long.map(([, t, n]) => t / n).sort((a, b) => a - b)[long.length >> 1] || 0, slow = new Set(long.filter(([, t, n]) => t > (long.length > 4 ? n * pace * 1.5 + 1.2 : 1.5 + n / 10)).map(([k]) => k)), sets = Array.from({ length: step }, (_, i) => left.filter((_, j) => j % step === i).reverse()); let bad = 0;
    for (const set of sets) {
      const texts = await hearMany(set.map(k => fs.readFileSync(k)), lang).catch(e => { if (e.stop && !e.daily) throw e; return null; });
      for (const [j, k] of set.entries()) {
        const { text } = items.find(v => keptAt(v, lang) === k), right = t => !stray(t, text) && alike(text, t) >= 0.7;
        // Much more sound than the words need: something else is in it, whatever the first listener wrote.
        if (!slow.has(k) && texts && alike(text, texts[j]) >= 0.85 && !stray(texts[j], text) || right(await hear(fs.readFileSync(k), lang, slow.has(k)))) fs.writeFileSync(sure(k), ''); else { bad++; console.log(`   does not say its line, made again: ${text}`); fs.rmSync(k); }
      }
    }
    return bad;
  };
  // Below 0.85 a line is said again. Only before the last round is ENOUGH accepted: then the listener
  // probably spells it differently each time. (Two mumbled words once got through because this came too early.)
  const ENOUGH = 0.78;
  for (let round = 1; round <= 3; round++) {
    if (round === 3) for (const v of missing()) if (held(v).score >= ENOUGH) settle(v);
    const groups = [], need = missing();
    for (const name of new Set(need.map(v => v.voice[0]))) { const own = need.filter(v => v.voice[0] === name), many = Math.ceil(own.length / TOGETHER); for (let i = 0; i < many; i++) groups.push(own.slice(Math.floor(own.length * i / many), Math.floor(own.length * (i + 1) / many))); }
    // All of them are finished before an error is passed on, so that no good recording is thrown away.
    const done = await Promise.allSettled(groups.map(async want => {
      // A line said all alone comes out strange (20 seconds long, or with its instructions). So it always
      // has company: lines of the same person, which are left out again afterwards.
      const g = [...want], pals = items.filter(v => v.voice[0] === want[0].voice[0] && !want.some(q => keptAt(q, lang) === keptAt(v, lang)));
      while (g.length < 4 && pals.length) { const v = pals.splice(((round - 1) * 2) % pals.length, 1)[0]; if (g.length % 2) g.unshift(v); else g.push(v); }
      // The rest of the recording costs nothing extra: the lines are said again, and the best take of each is kept.
      for (let i = 0, n = g.length; g.length < TOGETHER; i++) g.push(g[i % n]);
      // Kept until every line of it has been judged: a recording is worth more than anything else here.
      const raw = path.join(__dirname, '..', 'output', 'voices', `raw-${require('crypto').createHash('sha1').update(VOICE_MODEL + g[0].voice[0] + round + script(g, lang)).digest('hex')}.pcm`);
      const pcm = fs.existsSync(raw) ? fs.readFileSync(raw) : await record(script(g, lang), g[0].voice[0]); if (!pcm) return; fs.writeFileSync(raw, pcm);
      const cut = g.length === 1 ? [pcm] : pieces(pcm, g.length * 3), heard = await hearAll(cut, i => `${raw}.${i}.txt`), at = fit(heard, g.map(v => v.text));
      for (const [k, p] of at.entries()) if (p && want.includes(g[k]) && !fs.existsSync(keptAt(g[k], lang))) await rate(g[k], Buffer.concat(cut.slice(...p)), heard.slice(...p).join(' '));
      fs.rmSync(raw, { force: true }); cut.forEach((c, i) => fs.rmSync(`${raw}.${i}.txt`, { force: true }));
    }));
    const bad = done.find(d => d.status === 'rejected'); if (bad) throw bad.reason;
  }
  const lost = missing().filter(v => held(v).score < 0.7); missing().filter(v => !lost.includes(v)).forEach(settle);
  if (lost.length) throw Object.assign(new Error(`${lang}: the voice could not say ${lost.map(v => `"${v.text}" (heard: ${held(v).heard || 'nothing'})`).join(', ')}`), { unsaid: lost.map(v => v.text) });
  if (await twice()) { if (again >= 2) throw new Error(`${lang}: some lines are not said as they are written`); return speakAll(items, lang, again + 1); }
  // Every line must sound like the same person as that person's other lines.
  for (const name of new Set(items.map(v => v.voice.join()))) {
    const own = items.filter(v => v.voice.join() === name), at = v => pitch(fs.readFileSync(keptAt(v, lang))), all = own.map(at), known = all.filter(Boolean).sort((x, y) => x - y), usual = known[known.length >> 1];
    if (known.length < 3) continue;
    const deep = () => own.filter((v, i) => all[i] && all[i] < usual * 0.72);
    // This only makes a good film nicer, so a busy or used up helper ends it here and not the whole film.
    try { for (let take = 1; take <= 2 && deep().length; take++) {
      const want = deep().slice(0, 4), g = [...want, ...own.filter(v => !want.includes(v)).slice(0, 3)].map(v => ({ ...v, mood: 'gentle', voice: [v.voice[0], `${v.voice[1]}, always in the same light, clear voice, not deep and not whispering`] }));
      for (let i = 0, n = g.length; g.length < 12; i++) g.push(g[i % n]);
      const pcm = await record(script(g, lang), g[0].voice[0]); if (!pcm) continue;
      const cut = pieces(pcm, g.length * 3), heard = await Promise.all(cut.map(c => hear(c, lang))), at = fit(heard, g.map(v => v.text));
      at.forEach((p, k) => {
        const v = want.find(q => q.text === g[k].text); if (!p || !v) return; const one = Buffer.concat(cut.slice(...p)), i = own.indexOf(v), next = pitch(one);
        if (next > all[i] && !tooLong(v.text, one) && alike(v.text, heard.slice(...p).join(' ')) >= 0.85) { fs.writeFileSync(keptAt(v, lang), one); fs.rmSync(edged(keptAt(v, lang)), { force: true }); all[i] = next; }
      });
    } } catch (e) { if (!e.stop) throw e; console.log(`   kept as it is: ${e.message.slice(0, 80)}`); }
    // What is still too deep is lifted to nearly the usual height, at the same speed.
    deep().forEach(v => { const i = own.indexOf(v), k = Math.min(1.5, usual * 0.92 / all[i]); fs.writeFileSync(keptAt(v, lang), lift(fs.readFileSync(keptAt(v, lang)), k)); console.log(`   lifted from ${Math.round(all[i])} to ${Math.round(at(v))} (usually ${Math.round(usual)}): ${v.text}`); });
  }
  await trimmed();
  return items.map(v => keptAt(v, lang));
}

function decode(file) {
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=stop_periods=-1:stop_duration=0.55:stop_silence=0.45:stop_threshold=-42dB';
  const raw = execFileSync(ffmpeg, ['-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', file, '-af', trim, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

// A gentle music box in 3/4 time, plus chimes and wind where the story needs them.
function music(total, scenes, seed = 0) {
  const out = new Float32Array(Math.ceil(total * RATE));
  const note = (at, midi, len, vol, soft) => {
    const f = 440 * 2 ** ((midi - 69 + [0, 2, -3, 4, -1, 3, -4][seed % 7]) / 12), s = Math.floor(at * RATE), n = Math.min(out.length - s, Math.floor(len * RATE));
    for (let i = 0; i < n; i++) {
      const t = i / RATE, w = 2 * Math.PI * f * t;
      out[s + i] += soft ? vol * Math.min(1, t * 2) * Math.min(1, (len - t) * 2) * Math.sin(w) * 0.6
        : vol * Math.exp(-t * 3.2) * (Math.sin(w) + 0.35 * Math.sin(w * 2.01) * Math.exp(-t * 5) + 0.12 * Math.sin(w * 5.4) * Math.exp(-t * 14));
    }
  };
  const bars = [[60, [76, 79, 84]], [57, [72, 76, 81]], [53, [69, 72, 77]], [55, [71, 74, 79]], [60, [79, 76, 72]], [64, [76, 71, 79]], [53, [77, 72, 69]], [55, [74, 79, 71]]];
  const beat = [0.56, 0.5, 0.62, 0.53][seed % 4], turn = seed % 8;
  for (let b = 0; b * beat * 3 < total; b++) {
    const [root, tune] = bars[(b + turn) % bars.length], at = b * beat * 3;
    note(at, root - 12, beat * 3.2, 0.10, true); note(at, root - 5, beat * 3.2, 0.06, true);
    tune.forEach((m, i) => note(at + i * beat, m, 2, i ? 0.075 : 0.1));
  }
  const book = scenes.find(s => s.scene === 'book'), shine = scenes.find(s => s.scene === 'shine'), boat = scenes.find(s => s.scene === 'boat');
  if (book) [84, 88, 91, 96, 100, 103].forEach((m, i) => note(book.start + (book.end - book.start) * 0.56 + i * 0.08, m, 1.8, 0.13));
  if (shine) [72, 76, 79, 84, 88, 91, 96, 100].forEach((m, i) => note(shine.start + 1.1 + i * 0.09, m, 2.6, 0.17));
  if (boat) { // wind
    let low = 0, seed = 7; const s = Math.floor(boat.start * RATE), n = Math.floor((boat.end - boat.start) * RATE);
    for (let i = 0; i < n && s + i < out.length; i++) { seed = (seed * 16807) % 2147483647; low += 0.02 * ((seed / 1073741823 - 1) - low); out[s + i] += low * 0.5 * Math.sin(Math.PI * i / n); }
  }
  return out;
}

function writeWav(file, a) {
  const b = Buffer.alloc(44 + a.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + a.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(a.length * 2, 40);
  a.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2));
  fs.writeFileSync(file, b);
}

async function openBrowser() {
  return require('puppeteer').launch({ protocolTimeout: 60000, args: ['--no-sandbox', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'] });
}

const inline = (type, file) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
const BRAND = [inline('font/ttf', path.join(__dirname, '..', 'fonts', 'Baloo2-ExtraBold.ttf')), inline('image/png', path.join(__dirname, '..', '..', 'public', 'logo512.png'))];
async function openStage(page, story) {
  await page.goto(require('url').pathToFileURL(path.join(__dirname, 'stage.html')).href);
  await page.evaluate(async d => { const f = new FontFace('Story', `url(${d})`); await f.load(); document.fonts.add(f); }, story.fontData);
  await page.evaluate(async ([d, l]) => { const f = new FontFace('Brand', `url(${d})`); await f.load(); document.fonts.add(f); await window.setLogo(l); }, BRAND);
  if (story.play) await page.evaluate(u => window.setPlay(u), inline('image/jpeg', path.join(__dirname, 'invite', `${story.play}.jpg`)));
  await page.evaluate(s => window.setStory(s), { ...story, fontData: null });
}

async function poster(story, at, file, tmp) {
  const browser = await openBrowser();
  try {
    const page = await browser.newPage(); await openStage(page, story);
    const big = path.join(tmp, 'poster.png'); fs.writeFileSync(big, Buffer.from((await page.evaluate((t, q, en) => { window.still = true; if (window.cover) try { return window.cover(q, en); } catch (e) { console.error(e); window.setStory(S); } return window.poster(t); }, at, (story.asks || {})[story.lang] || story.name, (story.asks || {}).en || '')).slice(22), 'base64'));
    execFileSync(ffmpeg, ['-v', 'error', '-y', '-i', big, '-vf', 'scale=1280:720', file]);
  } finally { await browser.close(); }
}

// Looks at every line of a short: is everybody wholly in the picture?
async function cutOff(story) {
  const browser = await openBrowser();
  try { const page = await browser.newPage(); await openStage(page, story); return await page.evaluate(ts => ts.flatMap((t, i) => window.cutOff(t).map(id => `line ${i + 1} ${id}`)), story.lines.map(l => Math.max(l.start, l.end - 0.1))); } finally { await browser.close().catch(() => {}); }
}

// Every line of a story as a small numbered picture, twelve to a sheet, for the editor (editor.js).
async function sheets(story, lang = 'en') {
  const n = story.lines.length, timed = { fps: FPS, lang, seed: story.n || 1, cast: story.cast, rms: [], end: n * 4 + 4, lines: story.lines.map((l, i) => ({ ...l, text: l[lang], start: 0.6 + i * 4, end: 4 + i * 4 })), fontData: inline('font/ttf', path.join(__dirname, '..', 'fonts', FONTS[lang])) }, browser = await openBrowser();
  try {
    const page = await browser.newPage(), out = []; await openStage(page, timed);
    for (let from = 0; from < n; from += 12) {
      const to = Math.min(n, from + 12), image = await page.evaluate((a, b) => {
        const all = document.createElement('canvas'), g = all.getContext('2d'); all.width = 1920; all.height = Math.ceil((b - a) / 3) * 368; g.fillStyle = '#fff'; g.fillRect(0, 0, all.width, all.height);
        for (let i = a; i < b; i++) { window.shot(3 + i * 4); const x = ((i - a) % 3) * 640, y = Math.floor((i - a) / 3) * 368; g.drawImage(document.getElementById('c'), x + 4, y + 4, 632, 356); g.fillStyle = '#000'; g.fillRect(x + 4, y + 4, 74, 50); g.fillStyle = '#fff'; g.font = 'bold 40px Arial'; g.fillText(String(i + 1), x + 16, y + 44); }
        return all.toDataURL('image/jpeg', 0.85).slice(23);
      }, from, to); out.push({ from: from + 1, to, image });
    }
    return out;
  } finally { await browser.close().catch(() => {}); }
}

// Nobody may hang in the air: every pose of the film is drawn alone and the space under the feet is measured.
const AIR = 25; // on the toes, at the highest
async function floats(story) {
  const poses = [...new Set(story.lines.flatMap(l => Object.entries(l.on || {}).map(v => v.join('|'))))].map(v => v.split('|')), browser = await openBrowser();
  try {
    const page = await browser.newPage(); await openStage(page, story);
    return await page.evaluate((poses, most) => poses.flatMap(([id, act]) => {
      const gaps = Array.from({ length: 22 }, (_, i) => window.gap(id, act, 3 + i * 0.1)), high = Math.max(...gaps), up = gaps.filter(v => v > 16).length;
      return high > most || up > 10 ? [`${id} ${act}: ${high} high, ${up} of 22 pictures`] : [];
    }), poses, AIR);
  } finally { await browser.close().catch(() => {}); }
}

async function render(story, outFile, tmp, sound = 'mix.wav') {
  const total = Math.ceil(story.end * FPS), workers = Math.min(6, Math.max(2, os.cpus().length));
  // Each worker has a browser of its own: pages behind the front one fall asleep.
  const draw = async w => {
    const from = Math.floor(total * w / workers), to = Math.floor(total * (w + 1) / workers), part = path.join(tmp, `${story.tall ? 't' : 'p'}${w}.mp4`), browser = await openBrowser();
    const enc = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', part], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((ok, bad) => enc.on('close', code => (code ? bad(new Error('video encoding failed')) : ok()))); done.catch(() => {}); enc.stdin.on('error', () => {});
    try {
      const page = await browser.newPage(); await openStage(page, story);
      for (let f = from; f < to; f++) {
        const url = await page.evaluate(t => window.shot(t), f / FPS);
        if (!enc.stdin.write(Buffer.from(url.slice(23), 'base64'))) await new Promise(r => enc.stdin.once('drain', r));
      }
      enc.stdin.end(); await done;
    } catch (e) { enc.kill(); throw e; } finally { await browser.close().catch(() => {}); }
    return part;
  };
  const parts = await Promise.all(Array.from({ length: workers }, async (_, w) => { for (let go = 1; ; go++) try { return await draw(w); } catch (e) { if (go === 3) throw e; console.log(`   part ${w} again: ${e.message.split('\n')[0]}`); } }));
  const list = path.join(tmp, story.tall ? 'tall.txt' : 'parts.txt');
  fs.writeFileSync(list, parts.map(p => `file '${p}'`).join('\n'));
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', path.join(tmp, sound), '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', outFile]);
}

// Lays the voices on a time line and mixes in the music.
function timeline(story, lang, clips, outro, last) {
  // the closing card stays until the invitation has been said
  if (last) outro = Math.max(outro, last.length / RATE + 2);
  const same = (a, b) => (a.scene ? a.scene === b.scene : a.place === b.place && a.time === b.time);
  let t = START;
  const lines = clips.map((clip, i) => {
    const l = story.lines[i], next = clips[i + 1] && story.lines[i + 1], start = t, end = start + clip.length / RATE;
    t = end + (next && !same(next, l) ? PAUSE * 2.2 : PAUSE);
    return { scene: l.scene, place: l.place, time: l.time, on: l.on, at: l.at, prop: l.prop, zoom: l.zoom, who: l.who, text: l[lang], start, end };
  });
  const end = lines[lines.length - 1].end + outro, voice = new Float32Array(Math.ceil(end * RATE));
  clips.forEach((c, i) => { let peak = 0; for (const v of c) peak = Math.max(peak, Math.abs(v)); const g = 0.75 / (peak || 1), s = Math.floor(lines[i].start * RATE); c.forEach((v, j) => { voice[s + j] = v * g; }); });
  if (last) { let peak = 0; for (const v of last) peak = Math.max(peak, Math.abs(v)); const g = 0.75 / (peak || 1), s = Math.floor((lines[lines.length - 1].end + 1.2) * RATE); for (let j = 0; j < last.length && s + j < voice.length; j++) voice[s + j] += last[j] * g; }
  // Mouths follow the real loudness of each voice.
  const step = RATE / FPS, rms = Array.from({ length: Math.ceil(end * FPS) }, (_, f) => { let q = 0; for (let i = Math.floor(f * step); i < (f + 1) * step; i++) q += (voice[i] || 0) ** 2; return +Math.min(1, Math.sqrt(q / step) * 4).toFixed(3); });
  const bed = music(end, lines, [...story.title.en].reduce((a, q) => a + q.codePointAt(0), 0));
  return { lines, rms, end, card: outro - 0.6, mix: voice.map((v, i) => v + bed[i] * 0.55 * Math.min(1, (end - i / RATE) / 2)) };
}

// Makes the film, the upright teaser and the picture for one language.
// Two boys or two girls in one story must not sound the same: the second one gets a voice nobody has yet.
function voiceFor(story, who) {
  const cast = story.cast || {}, kind = (cast[who] || {}).kind, mine = VOICES[kind] || VOICES[who] || VOICES.narrator, same = Object.keys(cast).filter(q => cast[q].kind === kind), place = same.indexOf(who);
  if (place < 1 || !/^(boy|girl)$/.test(kind)) return mine;
  const taken = Object.keys(cast).filter(q => same.indexOf(q) < 1).map(q => (VOICES[cast[q].kind] || VOICES.narrator)[0]), free = ['Leda', 'Zephyr', 'Puck'].filter(v => !taken.includes(v));
  return [free[(place - 1) % free.length] || mine[0], `a cheerful little five year old ${kind} with a light high voice`];
}

// The short stops where something has just gone wrong or a question hangs in the air: then one wants to see the film.
function cliff(lines, seconds) {
  let sum = 0, best = [-1, 1];
  lines.forEach((l, i) => {
    sum += seconds[i] + PAUSE; if (sum > SHORT[1] || i >= lines.length - 5) return;
    const seen = Object.values(l.on || {}).join(' '), text = l.en || '', tense = (/fall/.test(seen) ? 3 : 0) + (/scared|surprised/.test(seen) ? 2 : /sad|angry|cry/.test(seen) ? 1.5 : 0) + (/\b(oops|oh no|bump|crash|splash|wait|gone|lost|stuck|broke|slipped|suddenly)\b/i.test(text) ? 3 : 0) + (/\?/.test(text) ? 1.5 : 0);
    const v = sum < SHORT[0] ? -1 + sum / 100 : tense + sum / 100; if (v >= best[0]) best = [v, i + 1];
  });
  return best[1];
}

// The letters a font file can draw. The server has no other fonts, so a letter missing here would be an empty box in the film.
function lettersOf(file) {
  const b = fs.readFileSync(file), set = new Set(); let o = 0; for (let i = 0; i < b.readUInt16BE(4); i++) if (b.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') o = b.readUInt32BE(20 + i * 16);
  for (let i = 0; i < b.readUInt16BE(o + 2); i++) {
    const q = o + b.readUInt32BE(o + 8 + i * 8), kind = b.readUInt16BE(q);
    if (kind === 4) { const n = b.readUInt16BE(q + 6) / 2; for (let j = 0; j < n; j++) for (let u = b.readUInt16BE(q + 16 + n * 2 + j * 2), end = b.readUInt16BE(q + 14 + j * 2); u <= end && u < 65535; u++) set.add(u); }
    if (kind === 12) for (let j = 0; j < b.readUInt32BE(q + 12); j++) for (let u = b.readUInt32BE(q + 16 + j * 12); u <= b.readUInt32BE(q + 20 + j * 12); u++) set.add(u);
  }
  return set;
}
function noLetters(lang, texts) {
  const has = ['Baloo2-ExtraBold.ttf', FONTS[lang]].map(f => lettersOf(path.join(__dirname, '..', 'fonts', f)));
  return [...new Set(texts.join('').replace(/[\s\u200b-\u200f\u2066-\u2069\ufe0f]/g, ''))].filter(c => !has.some(s => s.has(c.codePointAt(0))));
}
async function makeStory(story, lang, names) {
  const boxes = noLetters(lang, [story.title[lang], (story.hook || {})[lang], ...story.lines.map(l => l[lang]), BYE[lang], MORE[lang], APP[lang], FORYOU[lang]].filter(Boolean)); if (boxes.length) throw new Error(`These letters cannot be drawn: ${boxes.join(' ')}`);
  if (!SPOKEN[lang]) throw new Error(`No voices set up for "${lang}"`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kirdaar-'));
  try {
    const voiceOf = who => voiceFor(story, who);
    const clips = (await speakAll(story.lines.map(l => ({ text: l[lang], voice: voiceOf(l.who), mood: FEEL[String((l.on || {})[l.who]).split(' ')[1]] })), lang)).map(decode);
    const look = { fps: FPS, lang, seed: story.n || 1, title: (story.hook || {})[lang], hook: 3.2, cast: story.cast || {}, font: 'Story', name: story.title[lang], bye: BYE[lang], app: APP[lang], forYou: FORYOU[lang], play: HOOKS.includes(story.app) ? story.app : HOOKS[(story.n || 0) % HOOKS.length], fontData: 'data:font/ttf;base64,' + fs.readFileSync(path.join(__dirname, '..', 'fonts', FONTS[lang])).toString('base64') };
    const last = await invitation(lang), film = timeline(story, lang, clips, OUTRO, last); writeWav(path.join(tmp, 'mix.wav'), film.mix);
    if (story.cast) { const air = await floats({ ...look, ...film, mix: null }); if (air.length) throw new Error(`Somebody hangs in the air (${air.join('; ')})`); }
    { const cut = await cutOff({ ...look, ...film, mix: null }); if (cut.length) console.log(`   ⚠️ not wholly in the film: ${cut.join(', ')}`); }
    if (names.film) { // without it, only the short and the picture are made again
      await render({ ...look, ...film, mix: null }, names.film, tmp);
      names.times = { told: +(film.lines[film.lines.length - 1].end + 1).toFixed(2), end: +film.end.toFixed(2) };
      console.log(`✅ ${names.film} (${Math.round(film.end)} seconds)`);
    }
    if (story.cast) {
      // the picture shows the busiest happy moment, but never the very end
      const best = film.lines.slice(1, -2).reduce((a, l) => { const v = Object.values(l.on), n = v.length + v.filter(q => /jump|dance|surprised/.test(q)).length + (l.prop ? 1 : 0); return n > a[0] ? [n, l] : a; }, [0, film.lines[0]])[1];
      await poster({ ...look, ...film, asks: story.hook, mix: null }, (best.start + best.end) / 2, names.thumb, tmp);
      if (!names.short) return;
      const few = clips.slice(0, cliff(story.lines, clips.map(c => c.length / RATE)));
      const teaser = timeline(story, lang, few, OUTRO, last); writeWav(path.join(tmp, 'tall.wav'), teaser.mix);
      const upright = { ...look, ...teaser, mix: null, tall: true, title: (story.hook || {})[lang] || story.title[lang], hook: 3.2, bye: MORE[lang] };
      const cut = await cutOff(upright); if (cut.length) console.log(`   ⚠️ not wholly in the short: ${cut.join(', ')}`);
      await render(upright, names.short, tmp, 'tall.wav');
      console.log(`✅ ${names.short} (${Math.round(teaser.end)} seconds)`);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// A film must have its full length, a picture and a sound that can be heard, or it is not sent.
function checkFilm(file, least, size = '1920x1080') {
  const said = require('child_process').spawnSync(ffmpeg, ['-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '';
  const [, h, m, s] = said.match(/Duration: (\d+):(\d+):([\d.]+)/) || [], long = h * 3600 + m * 60 + +s, loud = +(said.match(/mean_volume: (-?[\d.]+)/) || [])[1];
  if (!(long >= least) || !(loud > -30) || !/Video: h264/.test(said) || !said.includes(size)) throw new Error(`${path.basename(file)} is not right: ${Math.round(long)} seconds, sound ${loud} dB`);
}

// The next time a film with these lines is made, every recording is listened to again; those of `wrong` (texts) are made anew.
function doubt(story, lang, wrong = []) {
  for (const l of story.lines) { const k = keptAt({ text: l[lang], voice: voiceFor(story, l.who), mood: FEEL[String((l.on || {})[l.who]).split(' ')[1]] }, lang); for (const f of [k.replace(/\.pcm$/, '.sure'), ...(wrong.includes(l[lang]) ? [k] : [])]) fs.rmSync(f, { force: true }); }
}
module.exports = { once, CARDS: [BYE, MORE, APP, FORYOU], doubt, stray, script, noLetters, HOOKS, invitation, INVITE, VOICES, hearMany, sheets, cliff, cutOff, floats, FONTS, pieces, fit, hear, alike, pitch, tooLong, keptAt, makeStory, checkFilm, speakAll, voiceFor, edges, foreign };
if (require.main === module) {
  const [file, lang = 'ur', outDir = path.join(__dirname, '..', 'output')] = process.argv.slice(2);
  const story = JSON.parse(fs.readFileSync(file, 'utf-8')), base = path.join(outDir, `${story.id}-${lang}`);
  fs.mkdirSync(outDir, { recursive: true });
  makeStory(story, lang, { film: `${base}.mp4`, short: `${base}-short.mp4`, thumb: `${base}-thumb.png` }).catch(e => { console.error('❌', e.message); process.exit(1); });
}
