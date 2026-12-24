// backend/animated/free.js — every AI request of the daily film goes through here, and only with
// GEMINI_FREE_KEY: a key without a payment card. So nothing can ever be billed. When Google's
// daily free amount is used up, the work stops calmly and goes on the next day.
const { fetchWithTimeout } = require('../fetchWithTimeout');
const wait = ms => new Promise(ok => setTimeout(ok, ms));
// Each has a free daily amount of its own (about 20 for a writer). The best comes first.
const WRITERS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview'];
const SMALL = process.env.KIRDAAR_SMALL_MODEL || 'gemini-3.5-flash-lite', LISTENER = process.env.KIRDAAR_LISTENER || 'gemini-transcribe-1';
// Who listens to the recordings, best first. The two transcribers write Urdu in Hindi letters, so only the general ones hear Urdu.
const GENERAL = [SMALL, 'gemini-3.1-flash-lite'], EARS = [LISTENER, 'gemini-3.5-transcribe', ...GENERAL];
// The free plan also counts requests per minute; this is the time between two of them.
const gap = m => (/tts/.test(m) ? 21000 : /lite/.test(m) ? 4500 : /transcribe/.test(m) ? 2200 : 13000);
const next = {}, spent = new Set(), used = {};
const over = model => Object.assign(new Error(`Today's free amount of ${model} is used up`), { daily: true, stop: true });

// Google switches old models off after a while. Then the newest one of the same kind takes its place by itself.
const gone = new Set(), heirs = {}; let known;
function heir(model, names) {
  const kind = m => (/tts/.test(m) ? 'tts' : /image|audio|live|embed|robot|computer|native|transcribe/.test(m) ? '' : /flash-lite/.test(m) ? 'lite' : /flash/.test(m) ? 'flash' : ''), want = /transcribe/.test(model) ? 'lite' : kind(model), v = m => +(/gemini-(\d+(?:\.\d+)?)/.exec(m) || [])[1] || 0;
  return names.filter(m => want && kind(m) === want && v(m) && !/pro/.test(m) && !gone.has(m)).sort((a, b) => v(b) - v(a) || a.length - b.length)[0];
}
async function follow(model, key) {
  gone.add(model);
  if (!known) try { const r = await fetchWithTimeout('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'X-Goog-Api-Key': key } }, 30000); known = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', '')); } catch (e) { return undefined; }
  const next = heir(model, known); if (next) { heirs[model] = next; console.log(`   ${model} no longer exists; ${next} does its work`); } return next;
}

async function call(model, body, { timeout = 180000, tries = 10 } = {}) {
  const key = process.env.GEMINI_FREE_KEY; while (heirs[model]) model = heirs[model];
  if (!key) throw Object.assign(new Error('GEMINI_FREE_KEY is missing'), { stop: true });
  for (let attempt = 1; ; attempt++) {
    if (spent.has(model)) throw over(model);
    const at = Math.max(Date.now(), next[model] || 0); next[model] = at + call.gap(model); await wait(Math.max(0, at - Date.now()));
    let res, why;
    try { res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key }, body: JSON.stringify(body) }, timeout); used[model] = (used[model] || 0) + 1; } catch (e) { why = e.message; }
    if (res && res.ok) return ((await res.json()).candidates?.[0]?.content?.parts || []).find(p => !p.thought) || {};
    if (res) {
      const said = await res.text(); why = `${model} ${res.status}: ${said.replace(/\s+/g, ' ').slice(0, 200)}`;
      if (res.status === 429 && /limit: 0\b/.test(said)) throw Object.assign(new Error(`${model} is not in the free plan of this key`), { stop: true });
      if (res.status === 429 && /per_?day/i.test(said)) { spent.add(model); throw over(model); }
      if (res.status === 404 && await follow(model, key)) return call(model, body, { timeout, tries });
      if (res.status >= 400 && res.status < 429) throw Object.assign(new Error(why), { stop: true });
    }
    // The free plan is often busy for some minutes. If it stays busy, tomorrow is another day.
    if (attempt === tries) throw Object.assign(new Error(`Google is too busy (${why})`), { busy: true, daily: true, stop: true });
    await wait(call.rest * Math.min(attempt, 8));
  }
}
// Asks the first of these that answers. A busy one costs its free amount too, so it is not asked again and again.
async function any(models, body) {
  let last; for (let round = 1; round <= 4; round++) {
    let busy = false;
    for (const m of models) try { return await call(m, body, { tries: 1 }); } catch (e) { if (!e.stop || /missing/.test(e.message)) throw e; busy = busy || !!e.busy; if (!last || !e.daily || e.busy) last = e; if (!e.daily && models.length > 1) console.log(`   ${e.message.slice(0, 120)}`); }
    if (!busy) break; await wait(call.rest * 4 * round);
  }
  throw Object.assign(new Error(`No free writer has time today (${last.message})`), { daily: true, stop: true });
}
const write = body => any(WRITERS, body);
call.gap = gap; call.rest = 15000;
module.exports = { heir, WRITERS, call, any, write, used, spent, SMALL, LISTENER, GENERAL, EARS };
