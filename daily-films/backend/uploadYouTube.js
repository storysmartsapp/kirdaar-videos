// backend/uploadYouTube.js
// Uploads 3 videos with AI SEO, thumbnails, playlists. Updates app videos.json.
//
// SAFETY: the Google account has more than one YouTube channel (Kirdaar and
// another). Before uploading anything, this script verifies the
// OAuth token is actually authorized as the Kirdaar channel and REFUSES to
// upload if it detects the wrong channel — this can never silently post to
// the wrong place.

require('dotenv').config({ path: '../.env' });
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const { makeShortSEO } = require('./generateSEO');

const PRIVACY = process.env.YOUTUBE_PRIVACY_STATUS || 'unlisted';

const LANG_NAMES = { en: 'English', ar: 'Arabic', hi: 'Hindi', ur: 'Urdu' };

// The ONLY channel this pipeline is allowed to upload to. Checked against
// both the channel title and the custom handle before every run.
const EXPECTED_CHANNEL = {
  titleContains: 'kirdaar',
  handleContains: 'kirdaarapp',
};

const PLAYLISTS = {
  en: '🇬🇧 English Stories — Kirdaar',
  ar: '🇸🇦 Arabic Stories — قصص عربية',
  hi: '🇮🇳 Hindi Stories — कहानियाँ',
  ur: '🇵🇰 Urdu Stories — کہانیاں',
};

function newestStoryFile() {
  const outDir = path.join(__dirname, 'output');
  const files = fs.readdirSync(outDir)
    .filter(f => f.startsWith('story-') && f.endsWith('.json'))
    .map(f => ({ f, t: fs.statSync(path.join(outDir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files.length ? path.join(outDir, files[0].f) : null;
}
function getAuth() {
  const o = new google.auth.OAuth2(
    process.env.YOUTUBE_CLIENT_ID, process.env.YOUTUBE_CLIENT_SECRET,
    'urn:ietf:wg:oauth:2.0:oob'
  );
  o.setCredentials({ refresh_token: process.env.YOUTUBE_REFRESH_TOKEN });
  return o;
}
function readJSON(dir, name) {
  const f = path.join(dir, name);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : null;
}

// ============================================================
// SAFETY CHECK — runs before ANY upload. Confirms the authenticated
// channel is genuinely Kirdaar, not the other channel
// that also lives on this same Google account.
// ============================================================
// Metadata calls are lightweight — no reason they should ever take long.
// The video/thumbnail uploads get their own, much more generous timeouts
// further down since those are real file transfers.
const META_TIMEOUT_MS = 30000;

async function verifyCorrectChannel(youtube) {
  const res = await youtube.channels.list({ part: ['snippet'], mine: true }, { timeout: META_TIMEOUT_MS });
  const channel = res.data.items?.[0];

  if (!channel) {
    throw new Error('SAFETY STOP: Could not detect any YouTube channel for this account. Aborting upload.');
  }

  const title = (channel.snippet?.title || '').toLowerCase();
  const handle = (channel.snippet?.customUrl || '').toLowerCase(); // e.g. "@kirdaarapp"

  console.log(`\n🔍 Channel check — Title: "${channel.snippet?.title}" | Handle: "${channel.snippet?.customUrl}"`);

  const titleOk = title.includes(EXPECTED_CHANNEL.titleContains);
  const handleOk = handle.includes(EXPECTED_CHANNEL.handleContains);

  if (!titleOk && !handleOk) {
    throw new Error(
      `SAFETY STOP: This upload token is authorized for channel "${channel.snippet?.title}" (${channel.snippet?.customUrl}), ` +
      `NOT the expected Kirdaar channel. Refusing to upload to avoid posting to the wrong channel. ` +
      `Re-run getYouTubeToken.js and make sure to select "Kirdaar" when Google asks which channel to use.`
    );
  }

  console.log('✅ Confirmed: uploading to the correct Kirdaar channel.\n');
  return channel;
}

async function ensurePlaylist(youtube, title) {
  const list = await youtube.playlists.list({ part: ['snippet'], mine: true, maxResults: 50 }, { timeout: META_TIMEOUT_MS });
  const found = (list.data.items || []).find(p => p.snippet.title === title);
  if (found) return found.id;
  const created = await youtube.playlists.insert({
    part: ['snippet','status'],
    requestBody: { snippet: { title }, status: { privacyStatus: 'public' } },
  }, { timeout: META_TIMEOUT_MS });
  console.log('   📂 Created playlist:', title);
  return created.data.id;
}
async function addToPlaylist(youtube, playlistId, videoId) {
  await youtube.playlistItems.insert({
    part: ['snippet'],
    requestBody: { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } },
  }, { timeout: META_TIMEOUT_MS });
}

function fallbackMeta(storyLang, audience) {
  const isParents = audience === 'parents';
  return {
    title: storyLang.title.slice(0, 95),
    description: isParents
      ? `${storyLang.title}\n\n💡 ${storyLang.lesson}\n\n#parenting #familylife #Kirdaar`
      : `${storyLang.title}\n\n💡 ${storyLang.lesson}\n\n#kidsstories #bedtimestories #Kirdaar`,
    tags: isParents
      ? ['parenting', 'family life', 'life lessons', 'Kirdaar']
      : ['kids stories','bedtime stories','moral stories','Kirdaar'],
  };
}

// A real multi-MB video file transfer legitimately needs room — this isn't
// a metadata call, so it gets a much longer bound (10 min) rather than the
// 30s used everywhere else. Still bounded, though: an upload that's
// genuinely stuck for 10 minutes is not going to finish on its own.
const UPLOAD_TIMEOUT_MS = 600000;
const THUMBNAIL_TIMEOUT_MS = 60000;

// publishAt: YouTube keeps the video private and makes it public by itself at that time.
async function uploadOne(youtube, code, videoPath, thumbPath, meta, audience, publishAt) {
  console.log(`\n📤 [${code}] ${meta.title}`);
  const madeForKids = audience !== 'parents';
  const lang = code.slice(0, 2), send = () => youtube.videos.insert({
    part: ['snippet','status'],
    requestBody: {
      snippet: {
        title: meta.title.slice(0,95),
        description: (meta.description||'').slice(0,4900),
        tags: (meta.tags||[]).slice(0,30),
        categoryId: '27',
        defaultLanguage: lang,
        defaultAudioLanguage: lang,
      },
      status: { privacyStatus: publishAt ? 'private' : PRIVACY, ...(publishAt ? { publishAt } : {}), selfDeclaredMadeForKids: madeForKids },
    },
    media: { body: fs.createReadStream(videoPath) },
  }, { timeout: UPLOAD_TIMEOUT_MS });
  // Only when YouTube itself says it failed: after a timeout the video may be there already.
  let res;
  for (let attempt = 1; !res; attempt++) {
    try { res = await send(); } catch (e) {
      const status = Number(e.code || (e.response && e.response.status));
      if (attempt === 3 || !(status >= 500 && status < 600)) throw e;
      console.log(`   YouTube is busy (${status}), trying again`); await new Promise(r => setTimeout(r, 30000 * attempt));
    }
  }
  const videoId = res.data.id;
  console.log(`   ✅ https://youtu.be/${videoId}`);
  if (thumbPath && fs.existsSync(thumbPath)) {
    try {
      await youtube.thumbnails.set({ videoId, media: { body: fs.createReadStream(thumbPath) } }, { timeout: THUMBNAIL_TIMEOUT_MS });
      console.log('   ✅ thumbnail set');
    } catch (e) { console.log('   ⚠️ thumbnail:', e.message.slice(0,80)); }
  }
  return videoId;
}

async function run() {
  const storyPath = newestStoryFile();
  if (!storyPath) return console.error('❌ No story.');
  const story = JSON.parse(fs.readFileSync(storyPath, 'utf-8'));
  const baseName = path.basename(storyPath, '.json');
  const outDir = path.join(__dirname, 'output');
  const assetDir = path.join(outDir, baseName + '-assets');

  const storyLang = {
    en: readJSON(assetDir, 'story-en.json'),
    ar: readJSON(assetDir, 'story-ar.json'),
    hi: readJSON(assetDir, 'story-hi.json'),
    ur: readJSON(assetDir, 'story-ur.json'),
  };
  const seo = readJSON(assetDir, 'seo.json') || {};

  const auth = getAuth();
  const youtube = google.youtube({ version: 'v3', auth });

  // ---- HARD SAFETY GATE ----
  // Whole script stops here if the token isn't confirmed as the Kirdaar
  // channel. No video is ever touched before this passes.
  try {
    await verifyCorrectChannel(youtube);
  } catch (e) {
    console.error('\n🛑 ' + e.message + '\n');
    process.exit(1);
  }

  story.youtube = story.youtube || {};

  for (const code of ['ar','en','ur','hi']) { // Arabic first: it brings most of the views
    const videoPath = path.join(outDir, `${baseName}-${code}.mp4`);
    const thumbPath = path.join(assetDir, `thumbnail-${code}.png`);
    if (!fs.existsSync(videoPath)) { console.log(`\n[${code}] ⚠️ no video, skip`); continue; }
    if (!storyLang[code]) { console.log(`\n[${code}] ⚠️ no story text, skip`); continue; }

    try {
      // Urdu used to be merged into the Hindi upload's title instead of
      // getting its own video/playlist — now each language uploads fully
      // independently, so no special-casing is needed here anymore.
      const meta = seo[code] || fallbackMeta(storyLang[code], story.audience);
      const videoId = await uploadOne(youtube, code, videoPath, thumbPath, meta, story.audience);
      // Save the video info FIRST — a playlist hiccup should never cause
      // us to lose an already-successful upload.
      story.youtube[code] = { videoId, url: 'https://youtu.be/' + videoId, title: meta.title };

      try {
        const plId = await ensurePlaylist(youtube, PLAYLISTS[code]);
        await addToPlaylist(youtube, plId, videoId);
        console.log('   ✅ added to playlist');
      } catch (e) {
        console.log('   ⚠️ playlist step failed (video is still live):', e.message.slice(0, 80));
      }

      // Upload the matching Short, if makeShort.js produced one for this
      // language — a Short-generation failure or missing file must never
      // take down the full video's already-successful upload, hence its
      // own try/catch nested here rather than being part of the outer one.
      const shortPath = path.join(outDir, `${baseName}-${code}-short.mp4`);
      if (fs.existsSync(shortPath)) {
        try {
          const shortMeta = await makeShortSEO(storyLang[code], LANG_NAMES[code], `https://youtu.be/${videoId}`);
          const shortId = await uploadOne(youtube, `${code}-short`, shortPath, null, shortMeta, story.audience);
          story.youtube[`${code}Short`] = { videoId: shortId, url: 'https://youtu.be/' + shortId, title: shortMeta.title };
          console.log('   ✅ short uploaded, linked to full video in description');
        } catch (e) {
          console.log('   ⚠️ short upload failed (full video is still live):', e.message.slice(0, 80));
        }
      }
    } catch (e) {
      console.error(`   ❌ [${code}] failed:`, e.message);
    }
  }

  try {
    fs.writeFileSync(storyPath, JSON.stringify(story, null, 2));
    console.log('\n💾 YouTube IDs saved to story file.');
  } catch (e) {
    // Never lose already-uploaded video links over a disk write hiccup —
    // they're still safely printed above in the per-language logs either way.
    console.log('⚠️ Could not save story file:', e.message);
  }

  try {
    // Parenting videos go in their own list: videos.json is shown to children.
    const listName = story.audience === 'parents' ? 'parent-videos.json' : 'videos.json';
    const videosJsonPath = path.join(__dirname, '..', 'public', listName);
    let list = [];
    if (fs.existsSync(videosJsonPath)) list = JSON.parse(fs.readFileSync(videosJsonPath, 'utf-8'));
    const entry = {
      id: baseName,
      date: new Date().toISOString(),
      lesson: storyLang.en ? storyLang.en.lesson : (story.lesson || ''),
      category: story.category || story.niche || 'Life Lessons',
      videos: {
        en: story.youtube.en ? { title: story.youtube.en.title, youtubeId: story.youtube.en.videoId } : null,
        ar: story.youtube.ar ? { title: story.youtube.ar.title, youtubeId: story.youtube.ar.videoId } : null,
        hi: story.youtube.hi ? { title: story.youtube.hi.title, youtubeId: story.youtube.hi.videoId } : null,
        ur: story.youtube.ur ? { title: story.youtube.ur.title, youtubeId: story.youtube.ur.videoId } : null,
      },
    };
    list.unshift(entry);
    fs.writeFileSync(videosJsonPath, JSON.stringify(list, null, 2));
    console.log(`💾 Added to public/${listName}.\n`);
  } catch (e) {
    console.log('⚠️ videos.json update failed:', e.message, '\n');
  }
}
// Without .catch() here, anything that throws and isn't already caught
// above becomes an unhandled rejection — Node exits non-zero but the
// actual error can print inconsistently (or get lost) depending on how
// the parent process captures output, which is exactly the "failed with
// no visible error" symptom this was causing.
module.exports = { getAuth, verifyCorrectChannel, ensurePlaylist, addToPlaylist, uploadOne, PLAYLISTS };

if (require.main === module) run().catch(e => {
  console.error('\n❌ uploadYouTube.js crashed:', e.message);
  console.error(e.stack);
  process.exit(1);
});