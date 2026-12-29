// backend/animated/channel.js — the queue of finished films. It lives on YouTube itself: each film
// is uploaded privately with a publishing time, and YouTube makes it public by itself, also when
// this system, GitHub or the laptop is off. The last line of every description says which film it is.
const { isLong } = require('./long');
const DAY = 864e5, HOUR = 6; // 6:00 UTC = 9 am in Qatar, 11 am in Pakistan: made at night, there in the morning
const FIRST = 4; // the very first film waits this many days, so that others stand behind it
const mark = (n, lang, short) => `Kirdaar story ${n} · ${lang}${short ? ' short' : ''}`;
const markOf = text => { const m = /Kirdaar story (\d+) · (ar|hi|ur|en)( short)?\s*$/.exec(text || ''); return m && { n: +m[1], lang: m[2], short: !!m[3] }; };

// When the next film comes out: the first day without one, never two on one day.
function slot(films, now = Date.now()) {
  const at = d => { const t = new Date(d); return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), HOUR); };
  const mine = films.filter(v => v.mark && !v.mark.short), last = Math.max(0, ...mine.map(v => +new Date(v.at)));
  let next = mine.length ? at(last) + DAY : at(now) + FIRST * DAY;
  while (next < now + 2 * 36e5) next += DAY;
  const taken = new Set(mine.map(v => at(v.at))); if (mine.length) for (let d = Math.max(at(now), Math.min(...taken)); d < next; d += DAY) if (d >= now + 2 * 36e5 && !taken.has(d)) return new Date(d).toISOString(); // a day that became empty
  return new Date(next).toISOString();
}
// If the very next day has no film, one that waits for a later day comes forward: best the leading language.
function forward(films, now, first) {
  const at = d => { const t = new Date(d); return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), HOUR); }, mine = films.filter(v => v.mark && !v.mark.short); let day = at(now); if (day < now + 2 * 36e5) day += DAY;
  if (!mine.length || mine.some(v => at(v.at) === day)) return null; const later = mine.filter(v => +new Date(v.at) > day && v.views === undefined).sort((a, b) => new Date(a.at) - new Date(b.at)), film = later.find(v => v.mark.lang === first) || later[later.length - 1];
  return film ? { film, short: films.find(v => v.mark && v.mark.short && v.mark.n === film.mark.n && v.mark.lang === film.mark.lang), at: new Date(day).toISOString() } : null;
}
const waiting = (films, now = Date.now()) => films.filter(v => v.mark && !v.mark.short && new Date(v.at) > now).length;

// The old system sends several films within one hour. While it runs, this one keeps its hands off.
// It was paused on 24 December 2026; what it sent before that no longer counts.
const PAUSED = Date.UTC(2026, 11, 24, 10);
function rival(films, now = Date.now()) {
  const other = films.filter(v => !v.mark && !v.long && v.privacy !== 'private' && new Date(v.at) > PAUSED && now - new Date(v.at) < 40 * 36e5 && new Date(v.at) <= now).sort((a, b) => new Date(a.at) - new Date(b.at));
  const i = other.findIndex((v, k) => other[k + 1] && new Date(other[k + 1].at) - new Date(v.at) < 36e5);
  return i < 0 ? '' : `another system is uploading too ("${other[i].title}"). Pause that one first`;
}

// A film we took back stays on YouTube, private, and counts for nothing. (Once such films were taken for another system.)
const takenBack = text => /Taken back: \d+ · \w+( short)?\s*$/.test(text || '');
// YouTube sometimes answers with how a video was an hour ago. What we took back ourselves is known from our own list.
const kept = (films, told) => { const back = new Set(told.flatMap(s => (s.back || []).flatMap(b => [b.id, b.short]))); return films.filter(v => !back.has(v.id)); };
// Our newest videos, private ones with their publishing time too.
async function films(youtube) {
  const opt = { timeout: 30000 }, me = (await youtube.channels.list({ part: ['contentDetails'], mine: true }, opt)).data.items[0], ids = []; let page;
  for (let i = 0; i < 6; i++) { const r = (await youtube.playlistItems.list({ part: ['contentDetails'], playlistId: me.contentDetails.relatedPlaylists.uploads, maxResults: 50, pageToken: page }, opt)).data; ids.push(...r.items.map(v => v.contentDetails.videoId)); page = r.nextPageToken; if (!page) break; }
  const out = [];
  for (let i = 0; i < ids.length; i += 50) for (const v of (await youtube.videos.list({ part: ['snippet', 'status', 'statistics', 'contentDetails'], id: ids.slice(i, i + 50), maxResults: 50 }, opt)).data.items) { if (takenBack(v.snippet.description)) continue; const m = markOf(v.snippet.description); out.push({ id: v.id, title: v.snippet.title, at: v.status.publishAt || v.snippet.publishedAt, mark: m, lang: m ? m.lang : v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage, short: m ? m.short : /#shorts/i.test(v.snippet.title + v.snippet.description), ...(isLong(v.snippet.description) ? { long: true } : {}), privacy: v.status.privacyStatus, state: v.status.uploadStatus, why: v.status.rejectionReason || v.status.failureReason, kids: v.status.madeForKids, views: v.status.privacyStatus === 'public' ? +(v.statistics || {}).viewCount || 0 : undefined }); }
  return out;
}
module.exports = { kept, takenBack, forward, mark, markOf, slot, waiting, rival, films };
