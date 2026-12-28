// backend/generateSEO.js
// Uses Gemini to write catchy title + tags + description per language.
require('dotenv').config({ path: '../.env' });
const fs = require('fs');
const path = require('path');
const { fetchWithTimeout } = require('./fetchWithTimeout');

const GEMINI_KEY = process.env.GEMINI_API_KEY;

function newestStoryFile() {
  const outDir = path.join(__dirname, 'output');
  const files = fs.readdirSync(outDir)
    .filter(f => f.startsWith('story-') && f.endsWith('.json'))
    .map(f => ({ f, t: fs.statSync(path.join(outDir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files.length ? path.join(outDir, files[0].f) : null;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Single call to Gemini for a JSON payload, with the actual failure reason
// surfaced instead of a generic parse error — a blocked/filtered prompt
// comes back as HTTP 200 with zero candidates, which used to look
// identical to "the model just didn't answer" with no way to tell them apart.
async function callGeminiJSON(prompt) {
  if (process.env.GEMINI_FREE_KEY && process.env.KIRDAAR_SMALL_MODEL) { const free = require('./animated/free'); return JSON.parse(((await free.any(free.GENERAL, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } })).text || '').replace(/```json|```/g, '').trim()); }
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + (process.env.KIRDAAR_SMALL_MODEL || 'gemini-2.5-flash') + ':generateContent?key=' + GEMINI_KEY;
  const res = await fetchWithTimeout(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0,200)}`);
  const data = await res.json();
  if (!data?.candidates?.length) {
    const reason = data?.promptFeedback?.blockReason || 'unknown';
    throw new Error(`Gemini returned no candidates (blockReason: ${reason})`);
  }
  const raw = data.candidates[0]?.content?.parts?.[0]?.text || '';
  if (!raw) throw new Error(`Gemini candidate had no text (finishReason: ${data.candidates[0]?.finishReason || 'unknown'})`);
  return JSON.parse(raw.replace(/```json/g,'').replace(/```/g,'').trim());
}

// Gemini calls occasionally fail transiently (network blip, momentary
// safety-filter false positive, malformed JSON on one try) — retry a few
// times before giving up. Previously a single failure went straight to the
// fallback/error, which is why some languages silently got bare-bones SEO
// (generic 3-tag list, no hashtags) while others got the full AI metadata.
async function withRetry(fn, maxAttempts = 3) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt === maxAttempts) throw e;
      process.stdout.write(`(retry ${attempt}/${maxAttempts - 1} after: ${e.message}) `);
      await sleep(3000 * attempt);
    }
  }
}

// Said openly, in every description.
const MADE = { English: 'Made by Kirdaar with the help of AI tools.', Urdu: 'کردار نے AI ٹولز کی مدد سے بنایا۔', Arabic: 'من إنتاج كردار بمساعدة أدوات الذكاء الاصطناعي.', Hindi: 'किरदार ने AI टूल्स की मदद से बनाया।' };
// Always there, whatever the AI writes. YouTube shows the first three above the title.
const HASHTAGS = {
  English: ['#KidsStories', '#BedtimeStories', '#Kirdaar', '#MoralStories', '#StoriesForKids', '#CartoonForKids', '#FamilyCartoon', '#Animation'],
  Urdu: ['#UrduKahani', '#BachonKiKahani', '#Kirdaar', '#اردو_کہانی', '#بچوں_کی_کہانیاں', '#UrduCartoon', '#MoralStories', '#UrduStories'],
  Arabic: ['#قصص_اطفال', '#قصص_قبل_النوم', '#Kirdaar', '#كرتون_اطفال', '#حكايات_اطفال', '#قصص_عربية', '#ArabicStories', '#KidsStories'],
  Hindi: ['#HindiKahani', '#BachchonKiKahani', '#Kirdaar', '#हिंदी_कहानी', '#बच्चों_की_कहानियाँ', '#HindiCartoon', '#MoralStories', '#HindiStories'],
};
const KEYWORDS = {
  English: ['kids stories', 'bedtime stories', 'stories for kids', 'moral stories for kids', 'cartoon for kids', 'animated story', 'short story for kids', 'Kirdaar'],
  Urdu: ['urdu kahani', 'bachon ki kahani', 'اردو کہانی', 'بچوں کی کہانیاں', 'urdu cartoon', 'urdu moral stories', 'sone ki kahani', 'Kirdaar'],
  Arabic: ['قصص اطفال', 'قصص قبل النوم', 'حكايات اطفال', 'كرتون اطفال', 'قصة قصيرة للاطفال', 'arabic stories for kids', 'Kirdaar'],
  Hindi: ['hindi kahani', 'bachchon ki kahani', 'हिंदी कहानी', 'बच्चों की कहानियाँ', 'hindi cartoon', 'moral stories in hindi', 'sone ki kahani', 'Kirdaar'],
};
// The words people search for, and the ones syncVideos.js knows a children's story by.
const KIND = { English: 'Bedtime Story for Kids', Urdu: 'بچوں کی کہانی', Arabic: 'قصص أطفال', Hindi: 'बच्चों की कहानी' };
// A title once came back half in Hindi letters and half in Urdu ones. Such an answer is asked again.
const STRANGE = { English: /[\u0600-\u06ff\u0900-\u097f]/, Urdu: /[\u0900-\u097f]/, Arabic: /[\u0900-\u097f]|[ٹڈڑںےہ]/, Hindi: /[\u0600-\u06ff]/ };
function oneScript(seo, langName) {
  const text = `${seo.title} ${seo.description}`; if (STRANGE[langName] && STRANGE[langName].test(text.replace(/#[^\s#]+/g, ''))) throw new Error(`letters of another language in: ${text.slice(0, 80)}`);
  // Arabic is sometimes typed with the Persian ye and kaf: it looks the same, but nobody finds it by searching.
  return langName === 'Arabic' ? JSON.parse(JSON.stringify(seo).replace(/ی/g, 'ي').replace(/ک/g, 'ك')) : seo;
}
// Most Urdu and Hindi parents type in English letters, so every title ends with such words, and with its subject if there is room.
const TYPED = { Urdu: 'Urdu Kahani for Kids', Hindi: 'Hindi Kahani for Kids' };
const TYPED_LINE = { Urdu: 'Bachon ki Urdu kahani, sone se pehle ki kahani.', Hindi: 'Bachchon ki Hindi kahani, sone se pehle ki kahani.' };
const latinOf = v => { const t = String(v || '').replace(/\s+/g, ' ').trim(); return /^[A-Za-z][A-Za-z' ]{5,34}$/.test(t) ? t : ''; };
function typed(title, langName, latin, short = false) {
  const tail = TYPED[langName]; if (!tail || /kahani/i.test(title)) return title;
  const own = tidy(title.replace(/\s*#shorts/ig, '')), end = short ? `${tail.split(' ').slice(0, 2).join(' ')} #Shorts` : tail, more = latinOf(latin), full = `${own} | ${more} | ${end}`;
  if (more && [...full].length <= 95) return full; return `${clip(own, 95 - 3 - end.length)} | ${end}`;
}
// A title once went out as "... | | Urdu Kahani": the AI had ended it with a bar of its own.
const tidy = t => String(t).replace(/\s*\|(?:\s*\|)+\s*/g, ' | ').replace(/^[\s|]+|[\s|]+$/g, '');
const clip = (t, n) => [...t].slice(0, n).join('').trim();
// Arabic and Urdu have look-alike letters. A title with the Urdu one in an Arabic word looks right and is not found.
const LETTERS = { ar: { '\u06cc': '\u064a', '\u06a9': '\u0643', '\u06c1': '\u0647', '\u06d2': '\u064a' }, ur: { '\u064a': '\u06cc', '\u0649': '\u06cc', '\u0643': '\u06a9', '\u0647': '\u06c1' } };
const rightLetters = (text, lang) => (LETTERS[lang] ? String(text).replace(/./gsu, c => LETTERS[lang][c] || c) : text);
const rightWords = (m, lang) => ({ ...m, title: tidy(rightLetters(m.title, lang)), description: rightLetters(m.description, lang), ...(m.tags ? { tags: m.tags.map(t => rightLetters(t, lang)) } : {}) });
function finish(story, langName, seo) {
  if (story.audience === 'parents') return seo;
  const words = KIND[langName] || KIND.English, known = /bedtime|for kids|قصة|قصص|कहानी|کہانی/i;
  let title = tidy(String(seo.title || story.title).replace(/[<>]/g, ''));
  if (TYPED[langName]) title = typed(title, langName, seo.latin); else if (!known.test(title) || (langName === 'English' && !/bedtime|for kids/i.test(title))) title = `${clip(title, 90 - words.length)} | ${words}`;
  const body = String(seo.description || `${story.title}\n\n${story.lesson}`).replace(/[<>]/g, '').replace(/#[^\s#]+/g, '').replace(/\n{3,}/g, '\n\n').trim();
  const tags = []; let size = 0; // YouTube refuses a video whose tags are over 500 characters together
  for (const t of [...KEYWORDS[langName].slice(0, 4), ...(seo.tags || []), ...KEYWORDS[langName].slice(4)]) { const v = String(t).replace(/[<>,#"]/g, '').trim(); if (!v || tags.some(q => q.toLowerCase() === v.toLowerCase()) || size + v.length + 3 > 450) continue; tags.push(v); size += v.length + 3; }
  // One spelling of the name, and no tags in a script the viewers do not read.
  const own = v => v.replace(/كيردار|كِردار|كيردآر/g, 'كردار').replace(/کیردار/g, 'کردار'), other = langName === 'Hindi' ? /[\u0600-\u06ff]/ : /[\u0900-\u097f]/;
  return { title: own(clip(title, 95)), description: own(`${body}${TYPED[langName] && !/kahani/i.test(body) ? `\n\n${latinOf(seo.latin) ? `${latinOf(seo.latin)}: ` : ''}${TYPED_LINE[langName]}` : ''}\n\n${HASHTAGS[langName].join(' ')}\n\n${MADE[langName]}`), tags: tags.map(own).filter(v => !other.test(v)) };
}

async function makeSEOOnce(story, langName, extraNote) {
  const isParents = story.audience === 'parents';
  const channelDesc = isParents
    ? "a parenting & family life-skills YouTube channel called Kirdaar, helping parents raise great kids"
    : "a kids' educational bedtime story channel called Kirdaar";
  const titleHint = isParents
    ? 'include an emoji and a word like parenting/family'
    : 'include an emoji and the word for kids/bedtime';
  const descHint = isParents
    ? '3-4 warm sentences: hook, what parents will learn, gentle call to subscribe. Then a blank line and 5 relevant hashtags.'
    : '3-4 warm sentences: hook, what kids learn, gentle call to subscribe. Then a blank line and 5 relevant hashtags.';
  const tagsHint = isParents
    ? 'relevant to parenting, family life, raising kids, the lesson'
    : 'relevant to kids stories, bedtime, the lesson';

  const prompt = `You are a YouTube SEO expert for ${channelDesc}.
Write honest, inviting metadata in ${langName} for this story. The title and description must say only what really happens in it: no exaggeration, no promises.
${extraNote || ''}

Story title: ${story.title}
Lesson: ${story.lesson}
What happens: ${(story.scenes || []).join(' ').slice(0, 2500)}

Return ONLY valid JSON, no extra text:
{
"title": "catchy YouTube title under 90 chars, ${titleHint}, ${langName}",${TYPED[langName] ? `
  "latin": "what this story is about in 2 to 5 ${langName} words, written in English letters exactly as a parent would type it in YouTube search, such as Do Bhai Aur Laal Gaari",` : ''}
  "description": "${descHint}",
  "tags": ["12-15 strong search keywords in ${langName} and English mix, ${tagsHint}"]
}`;

  return callGeminiJSON(prompt);
}

// The channel had zero cross-promotion to the actual app anywhere in its
// video descriptions — confirmed by checking a live uploaded video. Store
// impressions were consequently near-zero (49 in 28 days), since organic
// Play Store discovery is effectively dead for a brand-new "made for kids"
// app (no personalized recommendations) with no install history yet. This
// doesn't fix that on its own, but it's a real, zero-cost distribution
// channel that was sitting completely unused. Appended after Gemini's
// output (not left to Gemini to write) so the URL is never at risk of
// being dropped, mistranslated, or garbled by the model.
const APP_URL = 'https://play.google.com/store/apps/details?id=com.kirdaar.app';
const APP_CTA = {
  English: `📲 Get the Kirdaar app for daily stories, games & more: ${APP_URL}`,
  Arabic: `📲 حمّل تطبيق Kirdaar للقصص والألعاب اليومية: ${APP_URL}`,
  Hindi: `📲 रोज़ाना कहानियों और गेम्स के लिए Kirdaar ऐप डाउनलोड करें: ${APP_URL}`,
  Urdu: `📲 روزانہ کہانیوں اور گیمز کے لیے Kirdaar ایپ ڈاؤن لوڈ کریں: ${APP_URL}`,
};
function appendAppCTA(description, langName) {
  const line = APP_CTA[langName] || APP_CTA.English;
  return `${description}\n\n${line}`;
}

// The second line everybody sees: a promise that is kept every day, and all stories in this language.
const MORE = { English: '📺 A new story every day in Arabic, Hindi, Urdu or English. All English stories:', Arabic: '📺 قصة جديدة كل يوم بالعربية أو الهندية أو الأردية أو الإنجليزية. كل القصص العربية:', Hindi: '📺 हर दिन एक नई कहानी: अरबी, हिंदी, उर्दू या अंग्रेज़ी में। सभी हिंदी कहानियाँ:', Urdu: '📺 ہر روز ایک نئی کہانی: عربی، ہندی، اردو یا انگریزی میں۔ تمام اردو کہانیاں:' };
function addMore(description, langName, list) {
  if (!list) return description;
  const parts = description.split('\n\n'), i = parts.findIndex(p => p.includes(APP_URL));
  parts.splice(i < 0 ? 1 : i + 1, 0, `${MORE[langName]} https://www.youtube.com/playlist?list=${list}`); return parts.join('\n\n');
}

async function makeSEO(story, langName, extraNote) {
  const parsed = await withRetry(async () => oneScript(await makeSEOOnce(story, langName, extraNote), langName));
  const done = finish(story, langName, parsed);
  done.description = appendAppCTA(done.description, langName);
  return done;
}

// Shorts need different metadata than the full video: a punchier title with
// #Shorts (one of the two real signals YouTube uses to classify a video as
// a Short, alongside vertical <=60s format), and a hashtag-heavy description
// built to drive curiosity rather than summarize — the whole point of the
// teaser is that it does NOT give away the lesson, so viewers click through
// to the full video for that.
function shorts(seo, story, langName) {
  const { tags } = finish({ ...story, audience: 'kids' }, langName, { ...seo, tags: [story.title, ...(seo.tags || [])] });
  return { ...seo, description: `${String(seo.description || '').replace(/#[^\s#]+/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()}\n\n${['#Shorts', ...HASHTAGS[langName]].join(' ')}`, tags };
}
async function makeShortSEO(story, langName, fullVideoUrl, extraNote) {
  const isParents = story.audience === 'parents';
  const prompt = `You are a YouTube Shorts SEO expert for a ${isParents ? 'parenting & family life-skills' : "kids' educational bedtime story"} channel called Kirdaar.
Write a curiosity-driving, click-worthy YouTube Shorts title and description in ${langName} for a short teaser clip of this story. The teaser only shows the SETUP, not the ending or the lesson — the description should tease that there's more without revealing it, and should tell viewers to watch the full story linked below for the ending and the lesson.

Story title: ${story.title}
Lesson (do NOT reveal this in the short's title/description): ${story.lesson}
${(story.scenes || []).length ? `What the teaser shows, and nothing more: ${story.scenes.slice(0, 12).join(' ')}
Say only what really happens there. Do not invent a friend, a quarrel, magic or anything else; ask a question instead.
` : ''}${extraNote || ''}
Return ONLY valid JSON, no extra text:
{
  "title": "under 60 chars, curiosity-driving, must include the literal text #Shorts at the end, ${langName}",
  "description": "2-3 short punchy sentences building curiosity, do not reveal the lesson/ending, then a line saying to watch the full story for what happens next, then a blank line, then 6-8 relevant hashtags including #Shorts"
}`;
  // the same search words and hashtags as the full film: left to itself the AI gave shorts none, or only English ones
  const parsed = shorts(await withRetry(async () => oneScript(await callGeminiJSON(prompt), langName)), story, langName);
  if (!isParents) parsed.title = typed(parsed.title, langName, '', true);
  // The full-video link goes in the description itself, not a special API
  // field — there's no documented way to programmatically attach a
  // "related video" panel to a Short, so this is the reliable equivalent.
  parsed.description = `${parsed.description}\n\n▶️ ${{ Arabic: 'شاهد القصة كاملة', Hindi: 'पूरी कहानी देखें', Urdu: 'پوری کہانی دیکھیں' }[langName] || 'Watch the full story'}: ${fullVideoUrl}\n\n${MADE[langName] || MADE.English}`;
  parsed.description = appendAppCTA(parsed.description, langName);
  return parsed;
}

async function run() {
  const storyPath = newestStoryFile();
  if (!storyPath) return console.error('❌ No story.');
  const baseName = path.basename(storyPath, '.json');
  const assetDir = path.join(__dirname, 'output', baseName + '-assets');

  const read = c => { const f = path.join(assetDir, `story-${c}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f,'utf-8')) : null; };
  const langs = [
    { code: 'en', name: 'English', note: '' },
    { code: 'ar', name: 'Arabic', note: '' },
    { code: 'hi', name: 'Hindi', note: '' },
    // Urdu now gets its own real video (see makeVideo.js/uploadYouTube.js),
    // so it needs its own standalone SEO too, not a combined Hindi/Urdu
    // title forced onto the Hindi entry.
    { code: 'ur', name: 'Urdu', note: '' },
  ];

  const seo = {};
  console.log('\n🔎 Generating SEO (AI titles/tags/descriptions)\n');
  for (const l of langs) {
    const s = read(l.code);
    if (!s) { console.log(`   ${l.code}: skip (no translation)`); continue; }
    process.stdout.write(`   ${l.code} ... `);
    try {
      await new Promise(r => setTimeout(r, 2000));
      seo[l.code] = await makeSEO(s, l.name, l.note);
      console.log('✅');
    } catch (e) {
      console.log('❌', e.message, '— using fallback');
      const fallbackTags = s.audience === 'parents'
        ? ['parenting', 'family life', 'Kirdaar']
        : ['kids stories', 'bedtime', 'Kirdaar'];
      seo[l.code] = finish(s, l.name, { title: s.title, description: `${s.title}\n\n${s.lesson}`, tags: fallbackTags });
      seo[l.code].description = appendAppCTA(seo[l.code].description, l.name);
    }
  }

  fs.writeFileSync(path.join(assetDir, 'seo.json'), JSON.stringify(seo, null, 2));
  console.log('\n💾 Saved seo.json\n');
}

module.exports = { rightLetters, rightWords, typed, KEYWORDS, MADE, APP_URL, addMore, shorts, HASHTAGS, APP_CTA, oneScript, makeSEO, makeShortSEO, finish, appendAppCTA };

// Only auto-run the full SEO generation when this file is executed
// directly (node generateSEO.js) — uploadYouTube.js also imports
// makeShortSEO from this file, and that require() must not re-trigger
// the entire run() as a side effect.
if (require.main === module) run();
