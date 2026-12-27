// backend/animated/long.js — once a week the newest finished stories of one language become one long bedtime film.
// Families let such a film run in the evening, and hours watched count more than anything else on YouTube.
// Every finished film is kept in output/keep/ (GitHub's cache) for it; a story is new in only one long film.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const DAY = 864e5, MOST = 8, NEW = 3, CARD = 2.6;
const TITLES = {
  ur: (n, min, a) => `بچوں کی ${n} کہانیاں ایک ساتھ: ${a} | ${min} Minutes Urdu Kahaniyan for Kids`, hi: (n, min, a) => `बच्चों की ${n} कहानियाँ एक साथ: ${a} | ${min} Minutes Hindi Kahaniyan for Kids`,
  ar: (n, min, a) => `${n} قصص أطفال قبل النوم في فيديو واحد: ${a} | ${min} دقيقة`, en: (n, min, a) => `${n} Bedtime Stories for Kids in One Video: ${a} | ${min} Minutes`,
};
const ABOUT = {
  ur: n => `سونے سے پہلے سننے کے لیے کردار کی ${n} پُرسکون کہانیاں، ایک ہی ویڈیو میں۔ ہر کہانی الگ ہے، اور ہر ایک میں روزمرہ کی ایک چھوٹی سی مشکل ہے جسے بچے خود حل کرتے ہیں۔\n\nBachon ki Urdu kahaniyan, sone se pehle sunne ke liye.`,
  hi: n => `सोने से पहले सुनने के लिए किरदार की ${n} शांत कहानियाँ, एक ही वीडियो में। हर कहानी अलग है, और हर एक में रोज़मर्रा की एक छोटी सी मुश्किल है जिसे बच्चे ख़ुद सुलझाते हैं।\n\nBachchon ki Hindi kahaniyan, sone se pehle sunne ke liye.`,
  ar: n => `${n} قصص هادئة من كردار للاستماع قبل النوم في فيديو واحد. كل قصة مختلفة، وفي كل منها مشكلة صغيرة من الحياة اليومية يحلها الأطفال بأنفسهم.`, en: n => `${n} calm Kirdaar stories to listen to before sleep, in one video. Every story is different, and in each one children solve a small everyday problem by themselves.`,
};
const markLong = (n, lang) => `Kirdaar long film ${n} · ${lang}`, isLong = t => /Kirdaar long film \d+ · (ar|hi|ur|en)\s*$/.test(t || '');
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Which stories come into the next one: public, finished, at least three new ones, new ones first, never two long films in a week.
function choose(kept, done, films, lang, now) {
  const mine = done.filter(d => d.lang === lang), used = new Set(mine.flatMap(d => d.fresh)); if (done.some(d => now - new Date(d.at) < 6.5 * DAY)) return null;
  const out = kept.filter(k => k.lang === lang && films.some(v => v.mark && !v.short && v.mark.n === k.n && v.mark.lang === lang && v.views >= 0)).sort((a, b) => b.n - a.n), fresh = out.filter(k => !used.has(k.n)); if (fresh.length < NEW) return null;
  return { list: [...fresh, ...out.filter(k => used.has(k.n))].slice(0, MOST), fresh: fresh.slice(0, MOST).map(k => k.n) };
}
const titleOf = (lang, list, seconds) => { const min = Math.max(1, Math.floor(seconds / 60)), first = [...list[0].title]; let t = TITLES[lang](list.length, min, list[0].title); if ([...t].length > 95) t = TITLES[lang](list.length, min, `${first.slice(0, first.length - ([...t].length - 94)).join('').replace(/\s+\S*$/, '')}…`); return t; };
// Each story is announced by its own picture; only the last one keeps the closing invitation.
function parts(list) { let at = 0; return list.map((k, i) => { const from = at, take = i < list.length - 1 ? k.told : k.end; at += CARD + take; return { ...k, from, take }; }); }
async function join(list, file, ffmpeg) {
  const all = parts(list), args = ['-v', 'error', '-y'], f = [];
  all.forEach((k, i) => {
    args.push('-loop', '1', '-framerate', '24', '-t', String(CARD), '-i', k.thumb, '-t', k.take.toFixed(2), '-i', k.film);
    f.push(`[${i * 2}:v]scale=1920:1080,setsar=1,format=yuv420p,fade=in:0:8[c${i}]`, `anullsrc=r=44100:cl=stereo,atrim=0:${CARD}[s${i}]`, `[${i * 2 + 1}:v]fps=24,setsar=1,format=yuv420p[v${i}]`, `[${i * 2 + 1}:a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:${k.take.toFixed(2)},afade=out:st=${Math.max(0, k.take - 0.6).toFixed(2)}:d=0.6[a${i}]`);
  });
  f.push(`${all.map((_, i) => `[c${i}][s${i}][v${i}][a${i}]`).join('')}concat=n=${all.length * 2}:v=1:a=1[v][a]`);
  args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', file);
  await new Promise((ok, no) => execFile(ffmpeg, args, { timeout: 45 * 60e3, maxBuffer: 1e7 }, e => (e ? no(new Error(`long film: ${String(e.message).slice(-300)}`)) : ok())));
  return all.reduce((a, k) => a + CARD + k.take, 0);
}
// YouTube makes chapters from such lines; the first must be 0:00.
const chapters = list => parts(list).map(k => `${clock(k.from)} ${k.title}`).join('\n');

const KEEP = path.join(__dirname, '..', 'output', 'keep');
function keepFilm(s, lang, files, times, dir = KEEP) {
  fs.mkdirSync(dir, { recursive: true }); const base = path.join(dir, `${s.n}-${lang}`); fs.copyFileSync(files.film, `${base}.mp4`); fs.copyFileSync(files.thumb, `${base}.png`);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ n: s.n, lang, title: s.title[lang], ...times }));
  const all = keptFilms(dir).filter(k => k.lang === lang).sort((a, b) => b.n - a.n); for (const k of all.slice(MOST + 6)) for (const e of ['mp4', 'png', 'json']) fs.rmSync(path.join(dir, `${k.n}-${lang}.${e}`), { force: true });
}
function keptFilms(dir = KEEP) { return !fs.existsSync(dir) ? [] : fs.readdirSync(dir).filter(f => /^\d+-(ar|hi|ur|en)\.json$/.test(f)).map(f => { const base = path.join(dir, f.replace('.json', '')); return { ...JSON.parse(fs.readFileSync(`${base}.json`, 'utf8')), film: `${base}.mp4`, thumb: `${base}.png` }; }).filter(k => fs.existsSync(k.film) && fs.existsSync(k.thumb) && k.told > 60 && k.end >= k.told); }
module.exports = { choose, titleOf, parts, join, chapters, markLong, isLong, keepFilm, keptFilms, ABOUT, CARD };
