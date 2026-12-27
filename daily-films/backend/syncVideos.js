// backend/syncVideos.js
// Keeps the app's story list in step with the YouTube channel, whatever does
// the uploading. Reads YouTube's public feed, which needs no keys. That feed is
// sometimes "busy" (503) for a while: then it asks again, and at last reads the
// same list through the channel's own YouTube login, if that is there.
//
//   public/videos.json         -> children's stories (what the app shows)
//   public/parent-videos.json  -> parenting videos (never shown to children)
const fs = require('fs');
const path = require('path');

const CHANNEL_ID = 'UCKloP205oZwwnlXB1tSje5w'; // @kirdaarapp
// "UULF" + channel id = the channel's full-length videos, without Shorts.
const FULL_VIDEOS = `UULF${CHANNEL_ID.slice(2)}`;
const FEED_URL = `https://www.youtube.com/feeds/videos.xml?playlist_id=${FULL_VIDEOS}`;
const WAITS = [5, 10, 20, 40, 60]; // seconds between tries
// In storysmartsapp the app is a separate copy next to this one; KIRDAAR_APP says where.
const LISTS = path.join(process.env.KIRDAAR_APP || path.join(__dirname, '..'), 'public');
const KIDS_FILE = path.join(LISTS, 'videos.json');
const PARENTS_FILE = path.join(LISTS, 'parent-videos.json');

// One story's languages are uploaded within minutes of each other.
const SAME_STORY_MS = 45 * 60 * 1000;
// Leave very recent uploads for the next run, so a story is complete.
const SETTLE_MS = 60 * 60 * 1000;

function detectLang(title) {
  title = title.replace(/کردار/g, ''); // the channel's own name, also written this way in Arabic titles
  if (/[\u0900-\u097F]/.test(title)) return 'hi';
  if (/[ٹڈڑںےہکگچپھی]/.test(title)) return 'ur'; // letters Arabic doesn't use
  if (/[\u0600-\u06FF]/.test(title)) return 'ar';
  return 'en';
}

const PARENT_WORDS = /parent|famil|تربي|تربو|والدین|پیرنٹ|पेरेंट|पैरेंट|परवरिश|पालक/i;
const KID_WORDS = /bedtime|for kids|kids bedtime|قصة|قصص|कहानी|کہانی/i;

// Anything not clearly a children's story is treated as a parents' video:
// hiding a story is a smaller mistake than showing a child the wrong thing.
function isKidsStory(videos) {
  const titles = videos.en ? [videos.en.title] : Object.values(videos).filter(Boolean).map(v => v.title);
  return titles.length > 0 && titles.every(t => KID_WORDS.test(t) && !PARENT_WORDS.test(t));
}

function decodeXml(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
}

const LONG = /Kirdaar long film \d+ · (ar|hi|ur|en)\s*$/; // several stories in one: the app has each of them already
const storyOf = text => (LONG.test(text || '') ? { long: true } : 0) || (n => (n ? { story: +n[1], lang: n[2] } : {}))(/Kirdaar story (\d+) · (ar|hi|ur|en)\s*$/.exec(text || ''));

function parseFeed(xml) {
  return xml.split('<entry>').slice(1).map(e => ({
    youtubeId: (e.match(/<yt:videoId>([^<]+)</) || [])[1],
    title: decodeXml((e.match(/<title>([^<]*)</) || [])[1] || ''),
    published: (e.match(/<published>([^<]+)</) || [])[1],
    // our own films say in their description which story they belong to (animated/channel.js)
    ...storyOf((e.match(/<media:description>([^<]*)</) || [])[1]),
  })).filter(v => v.youtubeId && v.title && v.published);
}

// Groups uploads into stories: { date, videos: { en, ar, hi, ur } }
function groupStories(items) {
  const groups = [];
  for (const v of [...items].sort((a, b) => new Date(a.published) - new Date(b.published))) {
    const lang = detectLang(v.title);
    const g = groups[groups.length - 1];
    const fits = g && !g.videos[lang] && new Date(v.published) - new Date(g.date) < SAME_STORY_MS;
    const target = fits ? g : { date: new Date(v.published).toISOString(), videos: {} };
    if (!fits) groups.push(target);
    target.videos[lang] = { title: v.title, youtubeId: v.youtubeId };
  }
  return groups;
}

// The daily films: one story, a new language each day. Each joins the story it belongs to, and the story takes the
// date of its newest language: otherwise today's film would stand below older stories.
function addDaily(items, kids, now) {
  let added = 0; const list = kids.map(e => ({ ...e, videos: { ...e.videos } }));
  for (const v of [...items].sort((a, b) => new Date(a.published) - new Date(b.published))) {
    if (new Date(v.published) > now) continue;
    const id = `kirdaar-${v.story}`, { lang } = v; let e = list.find(q => q.id === id), fresh = false;
    if (!e) list.push(e = { id, date: new Date(v.published).toISOString(), lesson: '', category: 'Stories', videos: { en: null, ar: null, hi: null, ur: null } });
    if (!e.videos[lang]) { e.videos[lang] = { title: v.title, youtubeId: v.youtubeId }; fresh = true; }
    if (e.videos[lang].youtubeId === v.youtubeId && new Date(v.published) > new Date(e.date)) { e.date = new Date(v.published).toISOString(); fresh = true; }
    if (fresh) added++;
  }
  return { list, added };
}

function toEntry(group) {
  const videos = {};
  for (const l of ['en', 'ar', 'hi', 'ur']) videos[l] = group.videos[l] || null;
  const first = Object.values(videos).find(Boolean);
  return { id: `yt-${first.youtubeId}`, date: group.date, lesson: '', category: 'Stories', videos };
}

// A film of ours that got into the list as a story by itself moves to the story it belongs to.
function apart(items, list) {
  const ours = new Set(items.filter(v => v.story).map(v => v.youtubeId));
  return list.filter(e => { const ids = Object.values(e.videos).filter(Boolean).map(v => v.youtubeId); return /^kirdaar-/.test(e.id) || !ids.length || !ids.every(id => ours.has(id)); });
}

// A film that was put under the wrong language button moves to its own, if that place is free.
function rightButton(e) {
  if (/^kirdaar-/.test(e.id)) return e;
  const videos = { ...e.videos };
  for (const [lang, v] of Object.entries(e.videos)) { const own = v && detectLang(v.title); if (own && own !== lang && !videos[own]) { videos[own] = v; videos[lang] = null; } }
  return { ...e, videos };
}

function mergeFeed(items, kids, parents, now = Date.now()) {
  items = items.filter(v => !v.long);
  const moved = kids.filter(e => JSON.stringify(rightButton(e)) !== JSON.stringify(e)).length;
  kids = apart(items, kids.map(rightButton)); parents = apart(items, parents);
  const known = new Set([...kids, ...parents].flatMap(e => Object.values(e.videos).filter(Boolean).map(v => v.youtubeId)));
  const daily = addDaily(items.filter(v => v.story), kids, now);
  const fresh = groupStories(items.filter(v => !v.story))
    .filter(g => now - new Date(g.date) > SETTLE_MS)
    // The feed only holds 15 videos, so its oldest story can be cut in half;
    // that story was already saved in full by an earlier run.
    .filter(g => !Object.values(g.videos).some(v => known.has(v.youtubeId)))
    .map(toEntry);
  const newest = list => [...list].sort((a, b) => new Date(b.date) - new Date(a.date));
  return { // `added` is 0 only when the lists stay exactly as they are
    added: fresh.length + daily.added + moved,
    kids: newest([...daily.list, ...fresh.filter(e => isKidsStory(e.videos))]),
    parents: newest([...parents, ...fresh.filter(e => !isKidsStory(e.videos))]),
  };
}

const readList = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : []);
const writeList = (f, list) => fs.writeFileSync(f, JSON.stringify(list, null, 2));

const limit = () => ({ signal: AbortSignal.timeout(30000) });

async function readFeed(get) {
  const res = await get(FEED_URL, limit());
  if (!res.ok) throw new Error(`YouTube feed returned ${res.status}`);
  const items = parseFeed(await res.text());
  if (!items.length) throw new Error('YouTube feed had no videos in it');
  return items;
}

// Only looks, never changes anything. The login also sees private and scheduled films: those are left out.
async function readLogin(get, env) {
  const body = new URLSearchParams({ client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET, refresh_token: env.YOUTUBE_REFRESH_TOKEN, grant_type: 'refresh_token' });
  const login = await get('https://oauth2.googleapis.com/token', { method: 'POST', body, ...limit() });
  if (!login.ok) throw new Error(`YouTube login returned ${login.status}`);
  const headers = { authorization: `Bearer ${(await login.json()).access_token}` };
  const res = await get(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails,status&maxResults=15&playlistId=${FULL_VIDEOS}`, { headers, ...limit() });
  if (!res.ok) throw new Error(`YouTube list returned ${res.status}`);
  const items = ((await res.json()).items || []).filter(v => v.status.privacyStatus === 'public' && v.contentDetails.videoPublishedAt)
    .map(v => ({ youtubeId: v.contentDetails.videoId, title: v.snippet.title, published: v.contentDetails.videoPublishedAt, ...storyOf(v.snippet.description) }));
  if (!items.length) throw new Error('YouTube list had no videos in it');
  return items;
}

async function readChannel({ get = fetch, env = process.env, wait = s => new Promise(r => setTimeout(r, s * 1000)), say = console.log } = {}) {
  let why;
  for (let i = 0; i <= WAITS.length; i++) {
    if (i) await wait(WAITS[i - 1]);
    try { return await readFeed(get); } catch (e) { why = e.message; say(`Try ${i + 1}: ${why}`); }
  }
  if (!env.YOUTUBE_REFRESH_TOKEN) throw new Error(why);
  say('Reading the list through the YouTube login instead.');
  try { return await readLogin(get, env); } catch (e) { throw new Error(`${why}; ${e.message}`); }
}

async function run() {
  for (const f of [KIDS_FILE, PARENTS_FILE]) if (!fs.existsSync(f)) throw new Error(`${f} is missing`);
  const items = await readChannel();
  const out = mergeFeed(items, readList(KIDS_FILE), readList(PARENTS_FILE));
  if (out.added) { writeList(KIDS_FILE, out.kids); writeList(PARENTS_FILE, out.parents); }
  console.log(`✅ ${out.added} new. App now has ${out.kids.length} children's stories, ${out.parents.length} parenting videos set aside.`);
}

module.exports = { rightButton, readChannel, readLogin, detectLang, isKidsStory, parseFeed, groupStories, toEntry, mergeFeed, readList, writeList, KIDS_FILE, PARENTS_FILE };
if (require.main === module) run().catch(e => { console.error('❌ Sync failed:', e.message); process.exit(1); });
