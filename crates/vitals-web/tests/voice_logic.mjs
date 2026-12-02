// The bedside's voice — the 🎤 that listens and the patient who answers out loud — pulled out of
// the `bay.js` that ships and run against a fake recogniser and a fake speech engine.
//
// What it pins (2 Dec 2026, when the mic was rebuilt):
//
//   * the mic listens in the bedside's language, not always en-GB
//   * a heard question goes to her by itself; a heard order waits in the box for ➤
//   * a second press stops listening, and an error is said rather than swallowed
//   * she answers out loud only when she was asked out loud, in the language of her reply, with a
//     voice that runs on the device before one that sends the text away
//
// The block between "your voice and hers" and the `pagehide` line is run verbatim, so a rename
// or a move fails here loudly instead of testing a copy nobody runs.
//
//   node voice_logic.mjs <bay.js>

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const script = readFileSync(process.argv[2], 'utf8');
const START = '/* ─── your voice and hers';
const END = "addEventListener('pagehide'";
const a = script.indexOf(START), b = script.indexOf(END);
assert.ok(a >= 0 && b > a, 'the voice block is not in bay.js any more — renamed, or moved past its pagehide line');
const block = script.slice(a, b);

const PRO_F = { s: 'she', o: 'her', p: 'her' }, PRO_M = { s: 'he', o: 'him', p: 'his' }, PRO_N = { s: 'they', o: 'them', p: 'their' };

/** One bedside: the block run with the page around it faked, and a record of what it did. */
function bedside({ lang = '', mode = 'ask', station = false, who = 'Somchai · M 71', recogniser = true, voices = [] } = {}) {
  const log = { turns: [], fired: [], spoken: [], cancelled: 0, focused: 0, recognisers: [] };
  const el = () => ({
    value: '', disabled: false, title: '', attrs: {}, classes: new Set(), children: [], onclick: null,
    classList: { toggle(c, on) { on ? this.owner.classes.add(c) : this.owner.classes.delete(c); } },
    setAttribute(k, v) { this.attrs[k] = v; }, focus() { log.focused++; }, appendChild(c) { this.children.push(c); },
  });
  const els = { '#mic': el(), '#cmd': el() };
  for (const e of Object.values(els)) e.classList.owner = e;
  class Utterance { constructor(text) { this.text = text; this.volume = 1; } }
  const speech = {
    cancel() { log.cancelled++; }, speak(u) { log.spoken.push(u); }, getVoices() { return voices; },
  };
  class Recogniser {
    constructor() { this.started = false; this.stopped = false; log.recognisers.push(this); }
    start() { this.started = true; } stop() { this.stopped = true; }
  }
  const window = { speechSynthesis: speech };
  if (recogniser) window.webkitSpeechRecognition = Recogniser;
  const document = { createElement: () => { const e = el(); e.classList.owner = e; return e; } };
  const ep = () => ({ who, station });
  const pro = e => /·\s*M\b/.test((e || ep()).who) ? PRO_M : /·\s*F\b/.test((e || ep()).who) ? PRO_F : PRO_N;
  const ageOf = e => { const m = /·\s*[MF]\s*(\d{1,3})\b/.exec((e || ep()).who); return m ? +m[1] : null; };
  let api;
  const fire = x => log.fired.push({ text: x, voiced: api.VOICED });
  const turn = (cls, who, text) => log.turns.push({ cls, text });
  const $ = s => els[s];
  api = new Function('window', 'document', 'speechSynthesis', 'SpeechSynthesisUtterance', '$', 'turn', 'fire',
                     'ep', 'pro', 'ageOf', 'PRO_F', 'PRO_M', 'LANG', 'mode',
    block + `
    return { speechLang, replyLang, pickVoice, voiceShape, micTrouble, speakHer, hearButton,
             get VOICED() { return VOICED; } };`)(
    window, document, speech, Utterance, $, turn, fire, ep, pro, ageOf, PRO_F, PRO_M, lang, mode);
  return { api, log, els, mic: els['#mic'], box: els['#cmd'], heard(...parts) {
    const r = log.recognisers.at(-1);
    r.onresult({ results: parts.map(p => [{ transcript: p }]) });
  }, end() { log.recognisers.at(-1).onend(); } };
}

// ── the pure parts ───────────────────────────────────────────────────────────
{
  const { api } = bedside();
  assert.equal(api.speechLang('th'), 'th-TH', 'a Thai bedside listens in Thai');
  assert.equal(api.speechLang('en'), 'en-GB');
  assert.equal(api.speechLang(''), 'en-GB', 'no choice made is the English bedside');
  assert.equal(api.speechLang('xx'), 'en-GB');

  assert.equal(api.replyLang('เจ็บหน้าอกค่ะ'), 'th-TH', 'a Thai reply is read by a Thai voice');
  assert.equal(api.replyLang('It hurts when I breathe.'), 'en-GB');
  assert.equal(api.replyLang('ปวด here'), 'th-TH', 'any Thai in it and an English voice would garble it');

  const v = (name, lang, localService = true) => ({ name, lang, localService });
  assert.equal(api.pickVoice([v('Alex', 'en-US'), v('Kanya', 'th-TH')], 'th-TH', 'F').name, 'Kanya');
  assert.equal(api.pickVoice([v('Google UK English Female', 'en-GB', false), v('Samantha', 'en-US')], 'en-GB', 'F').name,
               'Samantha', 'a voice on the device beats a better match that sends the text away');
  assert.equal(api.pickVoice([v('Daniel', 'en-GB'), v('Kate', 'en-GB')], 'en-GB', 'F').name, 'Kate');
  assert.equal(api.pickVoice([v('Kate', 'en-GB'), v('Daniel', 'en-GB')], 'en-GB', 'M').name, 'Daniel');
  assert.equal(api.pickVoice([v('English Female', 'en-GB'), v('English Male', 'en-GB')], 'en-GB', 'M').name,
               'English Male', '"female" is not read as "male"');
  assert.equal(api.pickVoice([v('Thai', 'th_TH')], 'th-TH', null).name, 'Thai', 'Android writes th_TH');
  assert.equal(api.pickVoice([v('Alex', 'en-US')], 'th-TH', 'F'), null, 'no Thai voice is no voice, not an English one');
  assert.equal(api.pickVoice([], 'en-GB', 'F'), null, 'voices not loaded yet is the device default');

  assert.deepEqual(api.voiceShape('F', 30), { pitch: 1.1, rate: 0.95 });
  assert.deepEqual(api.voiceShape('M', 71), { pitch: 0.85, rate: 0.85 });
  assert.deepEqual(api.voiceShape('F', 6), { pitch: 1.3, rate: 0.95 }, 'a child sounds like one whatever her sex');
  assert.deepEqual(api.voiceShape(null, null), { pitch: 1, rate: 0.95 }, 'no sex on the label, no guess');

  assert.equal(api.micTrouble('aborted'), '', 'a stop is not an error');
  assert.match(api.micTrouble('not-allowed'), /blocked/);
  assert.match(api.micTrouble('no-speech'), /heard nothing/);
  assert.match(api.micTrouble('bad-grammar'), /\(bad-grammar\)/, 'an error nobody named is still said');
  for (const c of ['not-allowed', 'service-not-allowed', 'no-speech', 'audio-capture', 'network',
                   'language-not-supported', 'something-new']) {
    const words = api.micTrouble(c).split(/\s+/).filter(w => /\w/.test(w));
    assert.ok(words.length <= 12, `${c}: a sentence read before pressing again is twelve words or fewer`);
  }
}

// ── a question, heard ────────────────────────────────────────────────────────
{
  const s = bedside({ lang: 'th' });
  s.mic.onclick();
  const r = s.log.recognisers[0];
  assert.ok(r.started, 'the press starts listening');
  assert.equal(r.lang, 'th-TH', 'in the bedside’s language');
  assert.equal(r.interimResults, true, 'the words land in the box as they are heard');
  assert.ok(s.mic.classes.has('on') && s.mic.attrs['aria-pressed'] === 'true', 'and the mic says it is listening');
  assert.equal(s.log.spoken.length, 1, 'one silent word inside the press, so iOS lets her answer out loud later');
  assert.equal(s.log.spoken[0].volume, 0);
  s.heard('เจ็บ', 'ตรงไหน');
  assert.equal(s.box.value, 'เจ็บตรงไหน');
  s.end();
  assert.deepEqual(s.log.fired, [{ text: 'เจ็บตรงไหน', voiced: true }], 'a heard question goes, marked as spoken');
  assert.equal(s.box.value, '', 'and leaves the box the way a typed one does');
  assert.equal(s.api.VOICED, false, 'the mark is for that question only');
  assert.ok(!s.mic.classes.has('on') && s.mic.attrs['aria-pressed'] === 'false');
}

// ── an order, heard ──────────────────────────────────────────────────────────
for (const [mode, station] of [['order', false], ['ask', true]]) {
  const s = bedside({ mode, station });
  s.mic.onclick(); s.heard('adrenaline one milligram'); s.end();
  assert.deepEqual(s.log.fired, [], `${mode}${station ? ' at a station' : ''}: a heard order is not sent`);
  assert.equal(s.box.value, 'adrenaline one milligram', 'it waits in the box for ➤');
  assert.equal(s.log.focused, 1);
}

// ── stopping, nothing heard, errors, no recogniser ───────────────────────────
{
  const s = bedside();
  s.mic.onclick(); s.mic.onclick();
  assert.ok(s.log.recognisers[0].stopped, 'a second press stops listening');
  assert.equal(s.log.recognisers.length, 1, 'rather than starting a second recogniser');
  s.end();
  assert.deepEqual(s.log.fired, [], 'nothing heard, nothing sent');
  s.mic.onclick();
  s.log.recognisers[1].onerror({ error: 'not-allowed' });
  assert.match(s.log.turns.at(-1).text, /blocked/, 'a blocked microphone is said in the transcript');
  s.log.recognisers[1].onerror({ error: 'aborted' });
  assert.equal(s.log.turns.length, 1, 'a stop is not');
}
{
  const s = bedside({ recogniser: false });
  s.mic.onclick();
  assert.match(s.log.turns[0].text, /cannot listen/, 'a browser with no recogniser says so');
}
{
  const s = bedside();
  s.box.disabled = true;
  s.mic.onclick(); s.heard('hello'); s.end();
  assert.deepEqual(s.log.fired, [], 'a box that closed while listening (she died, the shift ended) sends nothing');
}

// ── her voice ────────────────────────────────────────────────────────────────
{
  const voices = [{ name: 'Daniel', lang: 'en-GB', localService: true }, { name: 'Kanya', lang: 'th-TH', localService: true }];
  const s = bedside({ who: 'Somchai · M 71', voices });
  s.api.speakHer('My chest hurts.');
  const u = s.log.spoken.at(-1);
  assert.equal(u.text, 'My chest hurts.');
  assert.equal(u.lang, 'en-GB');
  assert.equal(u.voice.name, 'Daniel');
  assert.equal(u.pitch, 0.85, 'he sounds like a man');
  assert.equal(u.rate, 0.85, 'of seventy-one');
  s.api.speakHer('เจ็บหน้าอก');
  assert.equal(s.log.spoken.at(-1).voice.name, 'Kanya', 'a Thai reply gets the Thai voice whoever asked in English');
  assert.ok(s.log.cancelled >= 2, 'each reply cuts off the one before rather than queueing behind it');

  const bubble = { children: [], appendChild(c) { this.children.push(c); } };
  s.api.hearButton(bubble, 'My chest hurts.');
  const btn = bubble.children[0];
  assert.equal(btn.type, 'button', 'the 🔊 is a button, so a keyboard reaches it');
  assert.equal(btn.attrs['aria-label'], 'hear him say it');
  const before = s.log.spoken.length;
  btn.onclick();
  assert.equal(s.log.spoken.length, before + 1, 'and pressing it reads her reply');

  // A visitor book on a chart page: the bay's case is somebody else, so the chart says who speaks.
  const voices2 = [{ name: 'Daniel', lang: 'en-GB', localService: true }, { name: 'Kate', lang: 'en-GB', localService: true }];
  const t = bedside({ who: 'Somchai · M 71', voices: voices2 });
  t.api.speakHer('Thank you for writing.', { sex: 'F', age: 80 });
  const v = t.log.spoken.at(-1);
  assert.equal(v.voice.name, 'Kate', 'the chart’s woman, not the bay’s man');
  assert.equal(v.pitch, 1.1);
  assert.equal(v.rate, 0.85, 'of eighty');
  const bubble2 = { children: [], appendChild(c) { this.children.push(c); } };
  t.api.hearButton(bubble2, 'Thank you.', PRO_F, { sex: 'F', age: 80 });
  assert.equal(bubble2.children[0].attrs['aria-label'], 'hear her say it', 'and the button names the chart’s patient');
  bubble2.children[0].onclick();
  assert.equal(t.log.spoken.at(-1).voice.name, 'Kate');
}

console.log('voice logic: the mic listens in the bedside’s language, sends questions and holds orders; she answers out loud when asked out loud');
