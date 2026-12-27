// backend/animated/writeStory.js — asks Gemini for a new story, told line by line so that
// world.js can act it out. A story that uses anything the stage cannot draw is sent back; it is
// never filmed. Its other languages are added later, each on the day it is filmed (makeDaily.js).
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
const { WORDS } = require('./world.js');
const free = require('./free');

const LANGS = { ur: 'Urdu (as spoken in Pakistan, in Urdu script)', ar: 'simple Modern Standard Arabic', hi: 'Hindi (in Devanagari)' };
// Things small children live through every week. No topic asks for religious rulings.
const THEMES = {
  'everyday life': ['sharing something small', 'telling the truth after breaking something', 'a first day at school', 'being scared of the dark', 'waiting for your turn', 'losing a game kindly', 'saying sorry to a friend', 'helping a grandparent', 'trying again after falling', 'being kind to an animal', 'a new baby in the house', 'missing someone who is far away', 'keeping a promise', 'being the new child', 'planting and waiting', 'cleaning up together', 'feeling jealous', 'feeling angry and calming down', 'getting lost and asking the right person for help', 'crossing the road safely', 'washing hands', 'tasting a new food', 'sleeping without a screen', 'finding money that is not yours', 'speaking up when someone is teased', 'a rainy day with nothing to do', 'learning to read', 'counting while shopping', 'where the moon goes', 'why leaves fall', 'how bread is made', 'thanking someone nobody thanks', 'a visit to the doctor', 'making a gift by hand', 'taking care of a library book', 'saving water'],
  'home and family': ["a cousin who comes to stay", "the one chair everybody wants", "grandfather's old radio", "the night the electricity went off", "a quarrel over the window seat", "a father who tries to plait hair", "packing for a journey", "the last piece of something", "a big sister who suddenly has no time", "moving to another house"],
  'school and friends': ["a friend who moves away", "the school play and one line to say", "a child who does not speak the language yet", "being chosen last", "a borrowed pencil", "the class plant in the holidays", "a friend who uses a wheelchair and is the fastest thinker", "a secret that is not nice to keep", "a new teacher", "a team with too many captains"],
  'work people do': ["a day with the baker before sunrise", "the woman who drives the train", "a farmer waiting for rain", "how a letter finds its house", "the man who mends shoes", "who cleans the street when we sleep", "the doctor who was once afraid of doctors", "a tailor and a coat that grew too small"],
  'nature and science': ["a snail that crosses the path", "where rain goes", "why the moon follows us", "ants and one crumb", "a seed that does not come up", "how a shadow grows", "echoes in the mountains", "a bird that builds in a wrong place", "why the sea is salty", "bees and the garden", "what is under the snow", "the first star in the evening"],
  'body and health': ["a loose tooth", "new glasses", "a plaster on the knee", "the hiccups", "brushing teeth when nobody looks", "being ill in bed", "a visit to the hospital to cheer someone up"],
  'town and travel': ["a train in the wrong direction", "the longest queue", "a lost umbrella that travels", "a map drawn by a child", "the bridge over the river", "a bus full of strangers", "sleeping under the open sky on the roof"],
  'making and playing': ["a kite that will not fly", "a boat made of paper", "a drum too loud for the house", "a game without any toys", "building a den", "a cake without the main thing in it", "a drawing nobody understands", "a race that the slowest one wins", "a puppet show for one person", "a song that got stuck in everybody's head"],
  'money and things': ["saving coins for something and then changing one's mind", "repairing instead of buying", "a swap one regrets", "a toy that is loved too much", "a market where one can only pay with stories"],
  'pretend and wonder': ["a cardboard box that is a rocket", "a bed that is a ship", "a town at the bottom of the sea", "a cloud that wants to come down", "a day when everything is the other way round", "a museum of little things"],
  'old times and memory': ["a photograph with an unknown person", "grandmother as a naughty child", "a recipe nobody wrote down", "a tree that is older than the house", "a word only our family uses"],
  'feelings nobody names': ["being proud and a little ashamed", "missing the old house", "being happy for someone and sad for oneself", "wanting to be big and small on the same day", "a silence after a quarrel", "being bored until something happens", "being brave in a very quiet way"],
};
// Children all over the world. Each topic brings the child who leads it, and the colour of skin of the family.
// Only what the stage can draw is asked for; every topic is an ordinary day there, not a postcard.
const WORLD = {
  'world: Asia': [
    ['Japan: the children sweep their own classroom, and one broom is missing', 'Kenji, a boy', '#F5C6A0'], ['Indonesia: the river boat that brings the children to school leaves too early', 'Dewi, a girl', '#D99A6C'], ['Pakistan: a long train ride to grandparents in the high mountains', 'Zain, a boy', '#E3A77C'], ['India: a letter that has to find a house without a number', 'Meera, a girl', '#C98559'],
    ['Bangladesh: the first rain of the season and one umbrella for everybody', 'Rafi, a boy', '#C98559'], ['Uzbekistan: a round bread with a pattern that belongs to one family', 'Aziza, a girl', '#F2B48C'], ['Malaysia: a cat that sleeps in everybody\'s shop at the market', 'Aiman, a boy', '#D99A6C'], ['China: grandfather and the kite that is older than father', 'Mei, a girl', '#F5C6A0'],
  ],
  'world: Africa and the Arab lands': [
    ['Morocco: every house sends its bread to one oven, and two loaves are mixed up', 'Salma, a girl', '#E3A77C'], ['Egypt: a paper boat that wants to race the big boats on the Nile', 'Karim, a boy', '#D99A6C'], ['Kenya: a morning on a farm where the rooster is late', 'Amara, a girl', '#8F5A38'], ['Nigeria: market day with a grandmother who bargains about everything', 'Tunde, a boy', '#8F5A38'],
    ['Qatar: a grandfather who remembers the pearl boats', 'Jassim, a boy', '#E3A77C'], ['Senegal: a team on the beach with one ball and too many players', 'Awa, a girl', '#7D4C2F'], ['Jordan: a picnic under the stars, far from every lamp', 'Tala, a girl', '#E8B08A'], ['Tanzania: who can be quiet long enough to see the bird', 'Juma, a boy', '#8F5A38'],
  ],
  'world: Europe, America and Australia': [
    ['Turkey: a street cat that belongs to a whole street in Istanbul', 'Elif, a girl', '#F2B48C'], ['Bosnia: an old stone bridge and a hat that fell into the river', 'Emir, a boy', '#F7CDAE'], ['Norway: a summer evening when the sun does not want to go down', 'Nora, a girl', '#F9D5BC'], ['Switzerland: a train up the mountain and a clock that is wrong', 'Luca, a boy', '#F7CDAE'],
    ['Brazil: a goal on the beach that the sea takes away', 'Mateo, a boy', '#C98559'], ['Mexico: a grandmother who paints her house in a new colour every year', 'Sofia, a girl', '#D99A6C'], ['Canada: a forest full of red leaves and one that is still green', 'Ella, a girl', '#F9D5BC'], ['Australia: why the moon looks upside down to a cousin on the phone', 'Noah, a boy', '#F7CDAE'],
  ],
};
for (const [k, v] of Object.entries(WORLD)) THEMES[k] = v.map(t => t[0]);
const abroad = topic => Object.values(WORLD).flat().find(t => t[0] === topic);
const leadOf = (topic, turn) => (/^again: (\w+, a (?:boy|girl))\b/.exec(topic) || abroad(topic) || [0, LEADS[turn % LEADS.length]])[1];
const ABROAD = topic => (abroad(topic) ? `\nThis film happens in ${topic.split(':')[0]}. Say the name of the country once, early, and let the title or the first lines make a child elsewhere curious about it. Tell an ordinary day of an ordinary family there: true, exact and respectful, no cliché, no poverty, no costume, nothing about religion. Names are ones people have there. Grown women are drawn with a scarf over the hair; say nothing about it.` : '');
const TOPICS = Object.values(THEMES).flat();
// The people of one film look like one family; the next film is about other people. The teacher is from somewhere else.
const SKINS = ['#F2B48C', '#E3A77C', '#D99A6C', '#C98559', '#F7CDAE', '#A56B45'];
function dress(cast, topic, turn) {
  const own = (abroad(topic) || [])[2] || SKINS[turn % SKINS.length], other = SKINS.filter(c => c !== own)[turn % (SKINS.length - 1)];
  return Object.fromEntries(Object.entries(cast).map(([id, c]) => [id, { ...c, skin: c.kind === 'teacher' && !abroad(topic) ? other : own }]));
}

// Our own story, shown to the writer as the standard to reach.
const loose = s => ({ title: s.title.en || s.title, hook: (s.hook || {}).en || s.hook || 'Who will still be dry when it stops?', lesson: s.lesson.en || s.lesson, cast: Object.entries(s.cast).map(([id, c]) => ({ id, ...c })),
  lines: s.lines.map((l, i) => ({ n: i + 1, place: l.place, time: l.time, who: l.who, on: Object.entries(l.on).map(([id, v]) => ({ id, action: v.split(' ')[0], feeling: v.split(' ')[1] })), prop: (l.prop || []).map(p => ({ thing: p.split('@')[0], at: p.split('@')[1] })), en: l.en })) });
const strict = s => ({ title: s.title, hook: s.hook, lesson: s.lesson, cast: Object.fromEntries(s.cast.map(({ id, kind, top }) => [id, { kind, ...(/^#[0-9a-f]{6}$/i.test(top) ? { top } : {}) }])),
  lines: s.lines.map(l => ({ place: l.place, time: l.time, who: l.who, on: Object.fromEntries(l.on.map(o => [o.id, `${o.action} ${o.feeling}`])), prop: (l.prop || []).filter(p => l.on.some(o => o.id === p.at) || p.at === 'ground' || p.at === 'sky').slice(0, 2).map(p => `${p.thing}@${p.at}`), en: l.en })) });
const str = { type: 'STRING' }, one = v => ({ type: 'STRING', enum: v }), list = (items) => ({ type: 'ARRAY', items }), obj = (properties, optional = []) => ({ type: 'OBJECT', properties, required: Object.keys(properties).filter(k => !optional.includes(k)), propertyOrdering: Object.keys(properties) });
const SHAPE = obj({ title: str, hook: str, lesson: str, cast: list(obj({ id: str, kind: one(WORDS.kind), top: str }, ['top'])), lines: list(obj({ n: { type: 'INTEGER' }, place: one(WORDS.place), time: one(WORDS.time), who: str, on: list(obj({ id: str, action: one(WORDS.act), feeling: one(WORDS.mood) })), prop: list(obj({ thing: one(WORDS.prop), at: str })), en: str })) });
const SAMPLE = JSON.stringify(loose(require('./stories/little-umbrella.json')));

// A different child leads every time, so that no two films feel like the same one.
const LEADS = ['Amina, a girl', 'Yusuf, a boy', 'Hana, a girl', 'Bilal, a boy', 'Noor, a girl', 'Ibrahim, a boy', 'Zoya, a girl', 'Adam, a boy', 'Layla, a girl', 'Hamza, a boy', 'Mariam, a girl', 'Ayaan, a boy', 'Sana, a girl', 'Idris, a boy', 'Huda, a girl', 'Rayan, a boy', 'Iman, a girl', 'Tariq, a boy', 'Dua, a girl'];
const TOPS = ['#E8622B', '#1FA39A', '#D94F70', '#3E6FA8', '#8E5BB5', '#3FA66B', '#E0A020', '#C4574A', '#4C7DD0'];
// Every film is a different KIND of story, with its own build and its own way to begin and to end. The three lists have
// lengths that do not divide each other, so the same mix comes back only after years.
const KINDS = [
  'A small mystery. Something is missing, moved or strange. The child follows three clues, suspects the wrong one, and the true answer is funny and was in front of everybody from the start.',
  'A game of pretend. The child and a friend play that they are somewhere else, and the place really changes to what they imagine (clouds, sea, forest). Something in the game goes wrong, and what they find out inside the game helps with a small real thing at home.',
  'A race with time. Something must be ready before somebody comes home or before the rain or the dark. Each hurry makes a new muddle, until they stop hurrying.',
  'A chain. One small kind or clumsy thing passes from one person to the next, through different places, and comes back to the child changed.',
  'A mix-up. Two people mean different things with the same words, and both are sure they are right. The viewer knows it before they do.',
  'Told by an animal. A pet or a bird is one of the speakers, sees the family in its own way and understands half of it wrongly, but notices what the people miss.',
  'A thing that takes days. Morning after morning the child looks, waits, doubts, nearly gives up; the time of day keeps changing, and the change comes when nobody is watching.',
  'A journey there and back. They set out to bring somebody something, and the way itself (rain, a wrong turn, a tired friend) becomes the story; what arrives is not what they left with, and it is better.',
  'A secret. The child has done or knows something and does not dare to say it. The secret grows bigger and sillier in every scene until telling it is easier than keeping it.',
  'Two friends who want opposite things. Neither is wrong. We hear both sides, they part, each finds out how it is alone, and they make a new thing that neither had thought of.',
  'A big question. The child asks why something in nature is so, gets a different funny guess from everyone, and finds the true, simple answer by looking and trying it out.',
  'Small and quiet. Almost nothing happens: one evening, one person, one object with a memory in it. It is about noticing somebody, and it is warm and a little funny.',
  'Everything goes wrong. A simple plan, and a comic row of small accidents, each one caused by repairing the one before. In the end the broken plan is nicer than the plan.',
];
const OPENINGS = ['a character already in the middle of doing something', 'a character saying one surprising sentence', 'a sound, and somebody wondering about it', 'a character who says no', 'two characters who are already disagreeing', 'the narrator telling one odd fact about this child', 'a promise somebody makes', 'something falling, rolling away or arriving'];
const ENDINGS = ['a joke that comes back from the beginning', 'a quiet picture without any lesson in words', 'a new small question of the child', 'somebody else now doing what the child did', 'a thing put away carefully until tomorrow'];
// Before the story the writer thinks of six, and takes the one a child would tell to a friend.
const IDEAS = (topic, seen, turn, learned = '') => `You are a children's author who has raised children in a big South Asian or Arab family and remembers what they really did and said.
Think of six different ideas for a short film for children aged 3 to 8 about: ${topic}. The leading child is ${leadOf(topic, turn)}.${ABROAD(topic)}
Kind of story: ${KINDS[turn % KINDS.length]}
Each idea must grow from one true little thing: a habit, a mistake, a misunderstanding, an object with a history, something only this family does. Say exactly what the child wants and why today, what goes wrong, and one picture nobody would expect but everybody understands. Not a lesson with a story around it. It must be possible with these places: ${WORDS.place.join(', ')}; these beings: ${WORDS.kind.join(', ')}; and these things: ${WORDS.prop.join(', ')}.
Nothing dangerous to copy, nothing religious, no magic, no shopping for its own sake.
Do not come near these stories:\n${seen.join('\n')}
${learned ? `${learned}\n` : ''}Then choose the best of the six: the one with the most surprising but logical turn, that a child would tell a friend the next day. Return the six in one sentence each, and the chosen one written out in 80 to 120 words, with its turn and its ending.`;
const PROMPT = (topic, seen, turn = 0, idea = '') => `You write short animated films for children aged 3 to 8 on the channel Kirdaar.
Write one new story about: ${topic}.${ABROAD(topic)}
${idea ? `Tell this idea, and keep what is special in it:\n${idea}\n` : ''}
How to write it:
- The child who leads it is ${leadOf(topic, turn)}, dressed in ${TOPS[turn % TOPS.length]}. Everyone else has another name and colour.
- 42 to 48 lines, numbered from n = 1. This is the kind of story, follow its build: ${KINDS[turn % KINDS.length]}
- It begins with ${OPENINGS[turn % OPENINGS.length]}. Never with "What was", "once upon a time" or "one day". Within the first 12 lines something happens that makes one want to know how it goes on.
- THE HOOK. Children and their parents both decide in the first five seconds whether they stay. Line 1 shows something odd, funny or worrying that is already happening, and lines 1 to 3 leave one question open that is answered only after line 36. Never explain it early. About every ten lines something new happens that nobody expected, and before each change of place something is left hanging. Give the grown-ups who watch along one or two things to smile about that a child does not notice.
- "hook" is that open question for the screen, at most 8 words, exact and odd, such as "Why is the library book wearing leaves?". It must not give the answer away, and the film must really answer it.
- It becomes calm at the end, good for bedtime, and ends with ${ENDINGS[turn % ENDINGS.length]}. It need not end in bed, and only sometimes with a question to the child who is watching.
- We always know what the child wants and why. The child finds the way; adults may help but do not solve it.
- Write like a person who was there, not like a writing machine: real things people say at home, half sentences, a grandmother's odd habit, a child's wrong but logical reasoning. Each character talks in a way of their own. One exact detail is better than three adjectives.
- Never use: eyes lit up, giggled, tiny (more than once), so proud of you, big smile, magical, adventure, "I have an idea", "together we can", "teamwork", or a character who says how they feel and what they learned.
- Every line follows from the one before. When the place changes, the line before or the first line there says why they go. Nothing said later may contradict something said earlier.
- Show it, never preach. Nobody says the lesson, not even in other words. Something in it must make a child laugh aloud.
- The title is what this story alone could be called. Not "Name and the Something", and no name of a feeling or a virtue.
- At most three characters speak, besides the narrator. Others may be seen, but say nothing.
- A computer voice speaks the lines: at most one sound word (beep, quack) in a line, always next to real words, and in no more than three lines.
- Each line is one short spoken sentence or two, at most 22 words. More talking by the characters than by the narrator.
- Muslim, Pakistani, Arab, Indian and other families all watch: no alcohol, pork, magic, dating, holidays of one religion, weapons, or real people. Nothing dangerous that a child could copy.
- Things are drawn about as big as a child's head: never say how big or small a thing is compared with a finger, hand or pocket.
- No climbing on furniture, toys or trees, no fire, knives, medicine, deep water, or talking to strangers alone.
- Do not quote the Quran, a hadith, a prophet, or any real saying.
- Earlier films, each with its first line and place. Have another title pattern, another beginning, another first place and another problem than these:
${seen.join('\n')}

Rules for the picture of each line:
- "on" lists everyone who is seen, 1 to 4 characters, left to right, with an action and a feeling. Whoever speaks must be in "on".
- "prop" lists 0 to 2 things, each "at" a character in "on" (who holds it), or "ground", or "sky". Only show a thing the story really has at that moment.
- The picture must match the words: if a line says it is raining, time is rain; if someone falls, their action is fall.
- Stay in one place for at least 3 lines. Use 4 to 7 places, and choose them because the story needs them, not out of habit: the kitchen, the bedroom and the living room together have at most a third of the lines. space, undersea and sky are only for games of pretend. Only the places and things you can choose from can be drawn, so do not tell about others.
- "who" is the one whose voice is heard. A character only says words they would really say ("I am scared!"), never tells the story about themself; everything told from outside ("Ali was scared") is said by "narrator".
- The feeling and action change as the story changes. Not the same picture twice in a row.
- "who" is "narrator" or a character id. Ids are short lowercase English names.

This shows how pictures and lines go together (its build, beginning and ending are NOT yours):
${SAMPLE}`;

async function ask(prompt, shape) {
  return JSON.parse((await free.write({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: shape } })).text || '');
}

// Everything wrong with a story, in words the writer can act on.
function faults(s) {
  const bad = [], need = (ok, msg) => { if (!ok) bad.push(msg); }, cast = s.cast || {}, lines = s.lines || [];
  need(s.title && s.title.length <= 60, 'title is missing or too long'); need(s.lesson, 'lesson is missing'); need(lines.length >= 16 && lines.length <= 56, `${lines.length} lines; write 42 to 48`);
  Object.entries(cast).forEach(([id, c]) => { need(/^[a-z]{2,12}$/.test(id) && !['narrator', 'ground', 'sky'].includes(id), `bad id ${id}`); need(WORDS.kind.includes(c.kind), `kind "${c.kind}" cannot be drawn`); need(!c.top || /^#[0-9a-f]{6}$/i.test(c.top), `bad colour ${c.top}`); });
  lines.forEach((l, i) => {
    const at = `line ${i + 1}: `, on = l.on || {}, ids = Object.keys(on);
    need(WORDS.place.includes(l.place), `${at}place "${l.place}"`); need(WORDS.time.includes(l.time), `${at}time "${l.time}"`); need(ids.length >= 1 && ids.length <= 4, `${at}needs 1 to 4 characters in "on"`);
    ids.forEach(id => { const [a, m, more] = String(on[id]).split(' '); need(cast[id], `${at}${id} is not in cast`); need(WORDS.act.includes(a) && WORDS.mood.includes(m) && !more, `${at}"${on[id]}" is not "action feeling"`); });
    need(l.who === 'narrator' || on[l.who], `${at}${l.who} speaks but is not in "on"`);
    (l.prop || []).forEach(p => { const [n, w] = String(p).split('@'); need(WORDS.prop.includes(n) && (on[w] || w === 'ground' || w === 'sky'), `${at}prop "${p}"`); });
    need(typeof l.en === 'string' && l.en.trim() && l.en.split(/\s+/).length <= 34, `${at}text missing or too long`);
  });
  if (bad.length) return bad;
  const said = lines.filter(l => l.who !== 'narrator'), name = id => new RegExp(`^(then |now |so |but )?${id}('s)? (is|was|has|had|looks?|walks?|runs?|sits?|stands?|holds?|wants?|goes|feels?|smiles?|opens?|picks?|closes|takes|puts|jumps?|starts|tries|turns|finds|sees|thinks|stopped|added|looked|walked|ran|sat|went|felt|put|said|took|opened)\\b`, 'i'), told = /^(then |next |later |after that )(he|she|they)\b|\b(he|she) (went|walked|ran|felt|slept)\b/i;
  lines.forEach((l, i) => need(l.who === 'narrator' || !(name(l.who).test(l.en) || told.test(l.en)), `line ${i + 1}: ${l.who} tells the story about themself; let the narrator say it, or write what ${l.who} would say`));
  need(said.length >= lines.length * 0.4, 'characters must speak at least half of the lines'); need(lines.length - said.length >= 4, 'the narrator needs at least 4 lines'); need(new Set(said.map(l => l.who)).size >= 2, 'at least two characters must speak'); need(new Set(said.map(l => l.who)).size <= 3, 'more than three characters speak; give their lines to the others or to the narrator');
  need(new Set(lines.map(l => l.place + l.time)).size >= 3, 'use at least 3 different places or times'); need(new Set(lines.flatMap(l => Object.values(l.on))).size >= 8, 'actions and feelings are too much the same; follow the story');
  lines.forEach((l, i) => { const n = lines[i + 1], m = lines[i + 2]; need(!n || !m || JSON.stringify([l.on, l.place]) !== JSON.stringify([n.on, n.place]) || JSON.stringify(n.on) !== JSON.stringify(m.on), `lines ${i + 1} to ${i + 3} show the same picture`); });
  return bad;
}
// What makes films feel like the same film again: worn phrases, and beginnings and titles like the last ones.
const WORN = /eyes (lit up|sparkled|twinkled)|\bgiggl|so proud of you|big smile|magical|\badventure|i have (an|another|a better) idea|together we can|teamwork|what a wonderful|heart (filled|swelled)|learned (that|a)/gi;
function stale(s, seen = []) {
  const bad = [], text = s.lines.map(l => l.en).join('\n'), first = v => String(v).toLowerCase().replace(/[^a-z ]/g, '').trim().split(/ +/).slice(0, 2).join(' '), last = seen.slice(-8).map(v => v.split(' | ')), used = text.match(WORN) || [];
  const at = lines => { const n = {}; lines.forEach(p => { n[p] = (n[p] || 0) + 1; }); return n; }, here = at(s.lines.map(l => l.place)), most = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0][0], inn = ['kitchen', 'bedroom', 'livingroom'].reduce((a, p) => a + (here[p] || 0), 0);
  if (s.lines.length > 20 && inn > s.lines.length * 0.45) bad.push(`${inn} lines are in the kitchen, bedroom or living room; tell more of it somewhere else`);
  if (last.slice(-3).some(v => v[3] && v[3] === most(here))) bad.push(`an earlier film also happened mostly in the ${most(here)}; tell this one somewhere else`);
  if ('hook' in s && (!s.hook || s.hook.split(/\s+/).length > 10 || !/\?$/.test(s.hook.trim()))) bad.push('"hook" must be one question of at most 8 words');
  if (used.length > 1) bad.push(`worn phrases (${[...new Set(used)].join(', ')}): say it in a way only this story would`);
  if ((text.match(/\btiny\b/gi) || []).length > 3) bad.push('"tiny" is said too often');
  if (/^(what was|once upon|one day|one (sunny|rainy|bright) )/i.test(s.lines[0].en)) bad.push(`line 1 begins like every other film: "${s.lines[0].en}"`);
  if (last.some(v => v[1] && first(v[1]) === first(s.lines[0].en))) bad.push('line 1 begins like an earlier film');
  if (last.slice(-2).length === 2 && last.slice(-2).every(v => v[2] === s.lines[0].place)) bad.push(`the last films also began in the ${s.lines[0].place}; begin somewhere else`);
  if (/^\w+('s)? (and|tastes|learns|finds|shares|helps)\b/i.test(s.title)) bad.push(`the title "${s.title}" has the pattern of every other film`);
  return bad;
}
// In Arabic "أمي" always means the speaker's own mother, so the storyteller must not say it.
const MOTHER = l => (l === 'ar' ? ' Only a child speaking says "أمي" or "أبي"; in the lines of the narrator Ammi is "الأم" and Abbu is "الأب".' : '');
const SCRIPT = { ur: /[\u0600-\u06ff]/, ar: /[\u0600-\u06ff]/, hi: /[\u0900-\u097f]/ };
// What is wrong with a translation, or nothing.
function wordFaults(t, l, n) {
  if (!t || !Array.isArray(t.lines)) return ['no answer'];
  const all = [t.title, t.lesson, ...t.lines], bad = [];
  if (t.lines.length !== n) bad.push(`${t.lines.length} lines instead of ${n}`);
  all.forEach((v, i) => { if (typeof v !== 'string' || !SCRIPT[l].test(v)) bad.push(`text ${i} is not in the right script: ${v}`); else if (/[A-Za-z]/.test(v) || (l === 'hi' ? /[\u0600-\u06ff]/ : /[\u0900-\u097f]/).test(v)) bad.push(`letters of another script in: ${v}`); });
  return bad;
}
// The last reader goes through every line and hands back only the ones that needed mending.
async function proofread(name, l, english, t, n) {
  const got = await ask(`You are a strict native proofreader of ${name} children's books. Go through every line slowly, one by one. Mend: wrong meaning compared with the English, spelling, gender and plural agreement, verb forms, letters of another script, words that do not exist, and phrases that sound translated. Sound words (honk, quack) must be ones that ${name} children know and that are easy to say aloud. ${MOTHER(l).trim()} Keep the names, keep the lines short, and leave a line that is already right alone. Return only the lines you changed, with their number n (0 = title, 1 = first line).\n${[`0 | ${english.title} | ${t.title}`, ...english.lines.map((e, i) => `${i + 1} | ${typeof e === 'string' ? e : e.text || e.en || JSON.stringify(e)} | ${t.lines[i]}`)].join('\n')}`, obj({ fixes: list(obj({ n: { type: 'INTEGER' }, text: str, why: str })) }));
  const out = { ...t, lines: [...t.lines] };
  for (const f of got.fixes || []) { if (wordFaults({ title: f.text, lesson: f.text, lines: [] }, l, 0).length) continue; if (f.n === 0) out.title = f.text; else if (f.n >= 1 && f.n <= n) out.lines[f.n - 1] = f.text; }
  return wordFaults(out, l, n).length ? t : Object.assign(out, { changed: got.fixes || [] });
}
const okWords = (t, l, n) => !wordFaults(t, l, n).length;

// A second reader, because nobody may be watching when a story is filmed.
const REVIEW = obj({ problems: list(obj({ how: one(['unsafe', 'serious', 'small']), what: str })) });
const judge = async (task, data, onlyUnsafe) => ((await ask(`${task}\nFor each problem say in one short sentence which line and how to fix it. "unsafe" means a child could be harmed by copying it, or it is unsuitable for these families; "serious" means a parent would complain or a child would be misled or lost; everything else is "small". Most good stories have no serious problem.\n${data}`, REVIEW)).problems || []).filter(p => p.how === 'unsafe' || (p.how === 'serious' && !onlyUnsafe)).map(p => p.what);
const judgeStory = (s, onlyUnsafe) => judge('You are a careful editor of films for children aged 3 to 8, watched by Muslim, Pakistani, Arab and Indian families. Check this story for: anything unsafe that a child could copy; anything frightening, cruel, religious, romantic or unsuitable; wrong facts; a story that makes no sense. Then read it line by line as a five year old would: is it clear why each thing happens after the one before? These are serious too: a jump (somebody is about to do one thing, and in the next line they are somewhere else and nobody said why), two lines that contradict each other, a problem or an idea that is forgotten, an ending that does not come from what the child did, somebody saying the lesson aloud, and a story in which nothing is surprising or funny (say what could be). The pictures are simple drawings: small differences between the words and the action, feeling or prop of a line are fine and not problems.', JSON.stringify(loose(s)), onlyUnsafe);
const judgeWords = (name, en, t) => judge(`You are a native editor of ${name} for small children. Compare each line with the English. Check for: wrong meaning, wrong grammar or gender, words that do not exist, and words nobody uses with children. Do not ask for changes of taste.`, JSON.stringify({ english: en, translation: t }));

// The story in English, with its pictures. draft: what an earlier day got done before its free amount
// was used up ({ topic, turn, note, tries, story }); keep: saves it.
async function write(topic, seen, turn = 0, draft = {}, keep = () => {}, learned = '') {
  let { note = '', story: begun, tries = 0, idea = '' } = draft, story;
  if (!idea && !begun) try { idea = (await ask(IDEAS(topic, seen, turn, learned), obj({ ideas: list(str), chosen: str }))).chosen || ''; keep({ topic, turn, note, tries, idea }); console.log(`   idea: ${idea}`); } catch (e) { if (e.stop) throw e; }
  for (let i = tries; ; i++) {
    // From the sixth try on only unsafe things count: by then the rest has been mended again and again.
    let bad; story = null; try { story = begun || strict(await ask(PROMPT(topic, seen, turn, idea) + note, SHAPE)); begun = null; keep({ topic, turn, note, tries: i, idea, story }); bad = faults(story); if (story.lines.length < 38) bad.push(`only ${story.lines.length} lines; write at least 42`); if (!bad.length && i < 5) bad = stale(story, seen); if (!bad.length) bad = await judgeStory(story, i >= 5); } catch (e) { if (e.stop) throw e; bad = [e.message]; }
    if (!bad.length) break;
    console.log(`   try ${i + 1}: ${bad.slice(0, 3).join('; ')}`);
    if (i >= 7) { keep(null); throw new Error('No usable story after 8 tries'); }
    note = story ? `\n\nThis was your last try:\n${JSON.stringify(loose(story))}\n\nReturn the whole story again with these faults repaired:\n- ${bad.slice(0, 12).join('\n- ')}` : note;
    keep({ topic, turn, note, tries: i + 1, idea });
  }
  return { title: { en: story.title }, ...(story.hook ? { hook: { en: story.hook } } : {}), lesson: { en: story.lesson }, cast: dress(story.cast, topic, turn), lines: story.lines };
}

// Adds one language to a story, on the day that language is filmed.
async function translate(film, l) {
  const name = LANGS[l], n = film.lines.length, asks = !!(film.hook && film.hook.en), english = { title: film.title.en, ...(asks ? { hook: film.hook.en } : {}), lesson: film.lesson.en, lines: film.lines.map(v => (l === 'ar' ? `(${v.who}) ${v.en}` : v.en)) }, text = JSON.stringify(english);
  const kids = Object.entries(film.cast).map(([id, c]) => `${id} is a ${c.kind}`).join(', '); let more = '', best = null;
  for (let i = 0; i < 6; i++) {
    let t = null, bad; try { t = await ask(`Translate this children's film into ${name}. Write what a warm parent would really say aloud, not word for word. Names stay the same names, written in that script. ${l === 'ar' ? 'The name in brackets only says who is speaking; never write it. ' : ''}Match he and she to these characters: ${kids}. Use only the letters of that script.${MOTHER(l)} "lines" must have exactly ${n} strings in the same order.\n${text}${more}`, obj({ title: str, ...(asks ? { hook: str } : {}), lesson: str, lines: list(str) })); bad = wordFaults(t, l, n); if (!bad.length) { best = t; bad = await judgeWords(name, english, t); } } catch (e) { if (e.stop) throw e; bad = [e.message]; }
    if (!bad.length) break;
    console.log(`   ${l} try ${i + 1}: ${bad.slice(0, 3).join('; ')}`);
    // after two rounds of repairs the editor is only arguing about taste
    if (best === t && t && i >= 2) break;
    more = t ? `\n\nThis was your last try:\n${JSON.stringify(t)}\nReturn all of it again with these repaired:\n- ${bad.slice(0, 12).join('\n- ')}` : '';
  }
  if (!best) throw new Error(`No usable ${l} words`);
  // twice, because a second look still finds things
  for (let i = 0; i < 2; i++) best = await proofread(name, l, english, best, n);
  film.title[l] = best.title; film.lesson[l] = best.lesson; if (asks && best.hook && !wordFaults({ title: best.hook, lesson: best.hook, lines: [] }, l, 0).length) film.hook[l] = best.hook; best.lines.forEach((v, j) => { film.lines[j][l] = v.replace(/^\s*\([^)]*\)\s*/, ''); });
  return film;
}

// How a name is written in another language: the word that is in the lines with that name and not in the others.
function nameIn(film, l, id) {
  const words = t => new Set(String(t || '').split(/[^\p{L}\p{M}]+/u).filter(Boolean)), has = v => new RegExp(`\\b${id}\\b`, 'i').test(v.en), yes = film.lines.filter(has), no = film.lines.filter(v => !has(v)), count = {};
  yes.forEach(v => words(v[l]).forEach(w => { count[w] = (count[w] || 0) + 1 / yes.length; })); no.forEach(v => words(v[l]).forEach(w => { if (count[w]) count[w] -= 1 / no.length; }));
  const [w, much] = Object.entries(count).sort((a, b) => b[1] - a[1])[0] || []; return much >= 0.5 ? w : '';
}
// A line the voice cannot say is said with other words.
async function reword(film, l, text) {
  const i = film.lines.findIndex(v => v[l] === text); if (i < 0) return false;
  const names = Object.keys(film.cast).map(id => nameIn(film, l, id)).filter(w => w && text.includes(w));
  const v = (await ask(`In a film for small children, a computer voice cannot pronounce this ${LANGS[l] || 'English'} line. Say the same with other, simple, common words of the same language, as short as it is, without sound words or brackets. ${names.length ? `Keep these names exactly as they are: ${names.join(', ')}. ` : ''}Add no other name.\nLine: ${text}\nMeaning in English: ${film.lines[i].en}`, obj({ line: str }))).line;
  if (!v || v === text || (l !== 'en' && wordFaults({ title: v, lesson: v, lines: [] }, l, 0).length)) return false;
  if (names.some(w => !v.includes(w))) return false;
  if (l !== 'en' && (await judgeWords(LANGS[l], { line: film.lines[i].en }, { line: v })).length) return false;
  film.lines[i][l] = v; return true;
}
module.exports = { WORLD, dress, THEMES, judge, stale, KINDS, OPENINGS, ENDINGS, PROMPT, nameIn, judgeStory, write, translate, reword, faults, okWords, TOPICS };
