/* What this page adds to vet.js. That file is generated in another project, so it stays as it
   is: this watches what it writes and puts it in plain words, in a useful order, in view.
   The texts matched below are vet.js's own. One that changes there shows up here unedited. */
const $ = (id) => document.getElementById(id);
const hero = $('vetHero'), title = $('heroTitle'), sub = $('heroSub'), bar = $('heroBar');
const banner = $('status'), report = $('report'), checks = $('checks');
let running = false, step = '', trouble = '', heard = false;

function make(tag, text, cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
// "Open the [options](#irTest)." with the words in brackets as a link
function rich(text) {
  return text.split(/(\[[^\]]+\]\([^)]+\))/).map((t) => {
    const m = /^\[(.+)\]\((.+)\)$/.exec(t);
    if (!m) return t;
    const a = make('a', m[1]);
    a.href = m[2];
    if (/^http/.test(m[2])) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  });
}
// One polite voice for screen readers: steps, problems and the result, not every log line.
function say(text) { $('say').textContent = text; }

// --- what's been added to this Sheen. The same names are in index.html, unticked, and vet.js
// keeps those ticks when it writes its own list over them.
const PARTS = { radio: 'LoRa radio', ir: 'IR receiver', amp: 'Amp and speaker', mic: 'Microphone' };
function nameParts() {
  for (const box of $('parts').querySelectorAll('input')) {
    const label = box.parentElement, model = /\(([^)]+)\)/.exec(label.textContent);
    const name = PARTS[box.dataset.part] || label.textContent.trim().replace(/^has /, '');
    label.title = '';
    label.replaceChildren(box, make('span', name));
    // Any I²S microphone will do, not only the one vet.js names.
    if (model && PARTS[box.dataset.part]) label.append(make('small', box.dataset.part === 'mic' ? 'I²S type' : model[1]));
  }
}
const hasIr = () => $('irTest').checked && !!$('parts').querySelector('[data-part=ir]:checked');

// --- while it runs
const STEPS = [
  [/^Connecting to the board.*/, 'Connecting to your Sheen…'],
  [/^The running firmware ignored.*/, 'Restarting your Sheen in flashing mode…'],
  [/^Rebooting the board.*/, 'Restarting your Sheen and watching its firmware start…'],
  [/^Listening to the microphone.*/, 'Listening to the microphone…'],
  [/^.*starting the exam.*/, 'Starting the check-up…'],
  [/^.*Reading chip.*/, 'Checking the chip and its memory…'],
  [/^.*Measuring rest levels.*/, 'Checking the pins…'],
  [/^.*Looking for solder bridges.*/, 'Looking for stray solder between the pins…'],
  [/^.*Asking the LoRa radio.*/, 'Checking whether the LoRa radio answers…'],
  [/^.*Listening for off-air.*/, 'Listening through the antenna…'],
  [/^.*Scanning the I2C.*/, 'Checking the sensor header…'],
  [/^.*Reading the installed.*/, 'Checking which firmware is on it…'],
  [/^.*Blinking the debug.*/, 'Blinking the small status light…'],
  [/^.* — ([^—]+…)$/, '$1'],
];
const PROBLEMS = [
  [/^No port chosen/, 'You didn’t pick a port, so nothing was checked. If your Sheen wasn’t in the list, try another cable or USB port, or hold [BOOT](#boot) while you plug it in.'],
  [/^Couldn't reach the board: .*(open|in use|busy).*\. Put it/i, 'Another app is using your Sheen’s port. Close any other serial monitor or browser tab that uses it, then press Diagnose again.'],
  [/^Couldn't reach the board/, 'Your Sheen didn’t answer, so nothing was checked. Hold the [BOOT button](#boot) while you plug in USB, let go, then press Diagnose again. If it still doesn’t, try another cable or USB port.'],
  [/^No vet protocol/, 'This doesn’t look like a Newsheen. If you know it is one, set Board to Newsheen in [Check-up options](#protocol). Other Retia boards are on [scriptkitty.sh](https://scriptkitty.sh).'],
  [/^The exam stopped: .*(module|import)/i, 'The check-up didn’t load, so nothing was checked. Check your connection, then reload the page.', 'The check-up didn’t load'],
  [/^The exam stopped/, 'Your Sheen stopped answering partway, so there’s no result. Plug it back in and press Diagnose again.'],
];
const TITLES = { 'No protocol': 'Is this a Newsheen?', 'Exam interrupted': 'The check-up stopped early' };

function relay() {
  const text = banner.textContent.trim();
  if (banner.classList.contains('banner-err')) {
    const known = PROBLEMS.find(([re]) => re.test(text));
    if (!known) return;
    const raw = /^(?:Couldn't reach the board|The exam stopped): (.+?)(?:\. Put it in.*)?$/.exec(text) || /\((.+)\)\./.exec(text);
    banner.replaceChildren(...rich(known[1]));
    trouble = known[2] || '';
    if (raw) banner.append(make('small', 'Details: ' + raw[1]));
    return;
  }
  if (!banner.classList.contains('banner-busy')) return;
  const left = /^Listening on the IR receiver… (\d+) s left(?: — (\d+) edges)?/.exec(text);
  if (left) {
    const signal = left[2] >= 6;           // as many as vet.js needs to pass it
    banner.textContent = `${signal ? 'Got a signal. Keep holding…' : 'Listening for your remote…'} ${left[1]} s left`;
    if (signal && !heard) say('Got a signal. Keep holding the button.');
    heard = signal;
    return;
  }
  const known = STEPS.find(([re]) => re.test(text));
  if (known) step = text.replace(...known);
  banner.textContent = step || text;       // anything else is esptool's own log
  if (/^Rebooting/.test(text)) {
    title.textContent = 'Restarting your Sheen';
    sub.textContent = 'Keep it plugged in while its firmware starts.';
    bar.style.setProperty('--rest', '10%');
    countUp();
  }
  if (known) say(banner.textContent);
}

// The bar as a number, for screen readers
function countUp() {
  bar.setAttribute('aria-valuenow', Math.round(parseFloat($('heroBarFill').style.width) * (100 - parseFloat(bar.style.getPropertyValue('--rest'))) / 100));
}

function phase() {
  if (hero.dataset.phase === 'working') {
    if (!running) begin();
    if (/^Hold still/.test(sub.textContent)) sub.textContent = 'Pick your Sheen if your browser asks, and keep it plugged in. This usually takes less than a minute.';
    else say(title.textContent + '. ' + sub.textContent);
    return;
  }
  if (!running) return;
  running = false;
  if (report.hidden) stopped(); else result();
}

function begin() {
  running = true;
  step = trouble = '';
  heard = false;
  banner.hidden = true;                    // the last run's message
  hero.classList.remove('repick');
  hero.classList.add('ran');
  // vet.js fills the bar before the remote test and the restart, so keep room for those.
  bar.style.setProperty('--rest', ($('bootCheck').checked ? 25 : 0) + (hasIr() ? 20 : 0) + '%');
  $('exam').focus({ preventScroll: true });
  // The status line and Stop are still to come below it, so a narrow window starts at the top.
  $('exam').scrollIntoView({ block: matchMedia('(max-width: 1000px)').matches ? 'start' : 'nearest' });
  say('Examining your Sheen.');
}

function reset() {
  report.hidden = banner.hidden = true;
  hero.classList.remove('repick');
  hero.dataset.phase = 'idle';
  title.textContent = 'Ready when you are';
  sub.textContent = 'Plug in your Sheen and press Diagnose.';
}

// No report: the lamp was never checked, so the cat stays asleep.
function stopped() {
  const again = $('pickRebooted');
  hero.dataset.phase = 'idle';
  title.textContent = trouble || TITLES[title.textContent] || title.textContent;
  if (again) {
    title.textContent = 'Pick your Sheen once more';
    banner.firstChild.textContent = 'Your Sheen restarted in flashing mode, so your browser lists it as a new device. ';
    again.textContent = 'Pick it again';
    const over = make('button', 'Start over', 'link'), help = make('small');
    over.type = 'button';
    over.addEventListener('click', () => { reset(); $('diagnose').focus(); });
    help.append(...rich('Not in the list? Unplug it, hold [BOOT](#boot) while you plug it back in, then pick it again.'));
    banner.append(help, over);
    hero.classList.add('repick');
  }
  if (again || title.textContent !== 'Ready when you are') sub.textContent = '';
  (again || banner).focus({ preventScroll: true });
  banner.scrollIntoView({ block: 'nearest' });
  say(title.textContent + '. ' + (again ? banner.textContent : ''));   // focus reads the message out
}

const RESULTS = {
  healthy: 'Nothing needs fixing. The details are below.',
  check: 'Nothing failed. The things to look at are below.',
  rework: 'Start with “Fix this” below.',
};
function result() {
  title.textContent = title.textContent.replace(/^Needs rework.*/, `Needs fixing: ${plural(faults, 'fault')}`).replace(' — ', ': ');
  sub.textContent = RESULTS[hero.dataset.phase];
  if (hero.dataset.phase === 'healthy' && checks.querySelector('.vet-untested, .vet-try')) {
    title.textContent = 'Healthy so far';
    sub.textContent = checks.querySelector('.vet-untested') ? 'Nothing it could check needs fixing. What it couldn’t test is below.' : 'Nothing it could check needs fixing. There’s one test for you to do below.';
  }
  const board = banner.querySelector('b'), about = checks.querySelector('.vet-about');
  if (board && about) about.append(' · ' + board.textContent);
  banner.hidden = true;                    // it only repeats the title
  $('result').focus({ preventScroll: true });
  $('exam').scrollIntoView({ block: 'nearest' });
}

// --- the report: faults first, then warnings, then everything that's fine, folded away
const WORDS = { pass: 'Passed', warn: 'Warning', fail: 'Fault', info: 'Note', skip: 'Skipped' };
const GROUPS = { Identity: 'Chip and memory', Pins: 'Pins', 'Solder bridges': 'Solder bridges', Radio: 'LoRa radio and antenna', I2C: 'Sensor header', Firmware: 'Firmware', Boot: 'Start-up' };
// What a finding means for the lamp. The first sentence is its title. Matched against the
// name and the reading together; the first match wins.
const MEANS = [
  ['warn', /declared not fitted/, 'Something is connected where a part you didn’t tick would go. If you’ve added it, tick it and run the check-up again. If not, look for a stray blob of solder.'],
  ['fail', /^GPIO16 /, 'The lamp’s LEDs won’t light until this is fixed.'],
  ['warn', /^GPIO16 /, 'The LEDs may not light. Solder may be touching their data pin.'],
  ['fail', /^GPIO17 /, 'The button won’t work until this is fixed.'],
  ['fail', /^GPIO3[56] /, 'Sensors on the sensor header won’t work until this is fixed.'],
  ['fail', /^GPIO(9|10) /, 'A LoRa radio won’t work reliably until this is fixed.'],
  ['fail', /^GPIO1 /, 'Unplug whatever is wired to test point TP4. Its voltage is too high and can destroy the chip.'],
  ['fail', /^(GPIO4 |IR receiver)/, 'The IR receiver won’t work until this is fixed.'],
  ['warn', /^IR receiver/, 'No signal from a remote. If you didn’t hold a button on one, ignore this or run the check-up again. If you did, the receiver may be the wrong type or the wrong way round. It needs its ground leg in the middle.'],
  ['warn', /^GPIO(21|47) /, 'The LoRa radio may not be soldered on properly.'],
  ['warn', /^GPIO/, 'Something is connected to a pin that should be quiet. A stray blob of solder is the usual cause.'],
  ['fail', /^LoRa radio/, 'The LoRa radio didn’t answer. Check its solder joints, starting with 3V3 and GND. If your Sheen doesn’t have one, untick it and run the check-up again.'],
  ['warn', /^Antenna.* hears/, 'The antenna works, but the radio reported a problem. Run the check-up again.'],
  ['warn', /^Antenna/, 'The radio barely hears anything. Check that its antenna is attached.'],
  ['fail', /^Microphone/, 'The microphone isn’t sending any sound.'],
  ['warn', /^Microphone/, 'The microphone sends something, but it doesn’t follow the sound around it.'],
  ['fail', /^(Chip|Flash|PSRAM) /, 'This isn’t the chip a Newsheen is built with, so some firmware won’t run.'],
  ['warn', /^PSRAM /, 'The chip reports no extra memory, so some firmware won’t run.'],
  ['fail', /^Boots into/, 'The firmware on it doesn’t start properly. Flashing it again often fixes that.'],
  ['warn', /^Boots into/, 'Your Sheen stayed in flashing mode. Unplug it and plug it back in.'],
  ['fail', /^Solder bridge/, 'Solder is joining pins that should be separate.'],
  ['fail', /^/, 'This doesn’t work as it should.'],
  ['warn', /^/, 'This is worth a closer look.'],
];
// Ticked parts a run may have no way to test. Unsaid, "healthy" would seem to cover them.
const UNTESTED = {
  ir: ['IR receiver', /^IR receiver/, 'The remote test was off. Turn it on in [Check-up options](#irTest), then run the check-up again.'],
  // vet.js lists the amp as soon as Newsheen Radio runs, but it can only be tried with a link.
  amp: ['Amp and speaker', null, 'They can only be tested while Newsheen Radio is running. [Flash it](../#flash), then run the check-up again with the boot check on.'],
  mic: ['Microphone', /^Microphone/, 'This check-up can’t test it. To try it yourself, [flash WLEDkitty](../#flash) and see if the lights follow sound.'],
};
const NO_LINK = 'Newsheen Radio is running, but the check-up didn’t see it join your Wi-Fi. Set up its Wi-Fi if you haven’t, then run the check-up again.';
function untested() {
  const names = [...checks.querySelectorAll('.vet-title')].map((n) => n.textContent);
  return [...$('parts').querySelectorAll(':checked')].map((box) => UNTESTED[box.dataset.part])
    .filter((part) => part && !(part[1] ? names.some((n) => part[1].test(n)) : checks.querySelector('.vet-link')))
    .map(([name, seen, why]) => {
      if (!seen && names.some((n) => /^Audio/.test(n))) why = NO_LINK;
      const row = make('div', '', 'vet-row vet-untested'), icon = make('span', '–', 'vet-icon'), body = make('div', '', 'vet-body'), text = make('p');
      icon.setAttribute('role', 'img');
      icon.setAttribute('aria-label', 'Not tested');
      text.append(...rich(why));
      body.append(make('div', name, 'vet-title'), text);
      row.append(icon, body);
      return row;
    });
}
function section(name, rows) {
  return rows.length ? [make('h3', name), ...rows] : [];
}
// A row leads with plain words; its first sentence is the title. vet.js's own words follow.
function lead(row, text, label) {
  const body = row.querySelector('.vet-body'), tech = make('div', '', 'vet-tech');
  const [, first, more] = /^(.+?\.)(?: (.+))?$/.exec(text);
  body.querySelector('.vet-title').className = 'vet-part';
  tech.append(make('p', label, 'vet-for'), ...body.children);
  body.append(make('div', first, 'vet-title'), ...(more ? [make('p', more)] : []), tech);
}
function explain(row, kind) {
  const text = row.querySelector('.vet-title').textContent + ' ' + row.querySelector('.vet-detail').textContent;
  lead(row, MEANS.find(([k, re]) => k === kind && re.test(text))[2], 'For whoever fixes it');
}
// The speaker test is the one thing you do yourself, so it starts with the link to press.
function invite(row) {
  const play = [...row.querySelectorAll('.vet-link')].find((a) => /sing/i.test(a.textContent));
  row.classList.add('vet-try');
  if (!play) return;
  lead(row, 'Play a tune through the speaker. If you hear it, the amp and speaker work. It interrupts anything already playing.', 'Details');
  play.textContent = 'Play the tune';
  play.className = 'vet-link btn small';
  row.querySelector('.vet-tech').before(play);
  const hint = row.querySelector('.vet-hint');
  if (hint) hint.textContent = hint.textContent.replace('Make it sing', play.textContent);
}
// One problem can show on several pins, so findings that say the same become one.
const titleOf = (row) => row.querySelector('.vet-title').textContent;
function merge(rows, into = []) {
  for (const row of rows) {
    const same = into.find((r) => titleOf(r) === titleOf(row) || /^The LoRa radio didn/.test(titleOf(r)) && /^The LoRa radio may/.test(titleOf(row)));
    if (!same) { into.push(row); continue; }
    row.querySelector('.vet-for').remove();
    same.querySelector('.vet-tech').append(...row.querySelector('.vet-tech').children);
  }
  return into;
}
let faults = 0;
const plural = (n, word) => `${n} ${word}${+n === 1 ? '' : 's'}`;
function arrange() {
  const groups = new Map(), skipped = untested();
  let fix = [], look = [], use = [];
  let group;
  for (const n of checks.children) {
    if (n.classList.contains('tag-head')) { group = []; groups.set(n.textContent, group); continue; }
    const kind = Object.keys(WORDS).find((k) => n.classList.contains('vet-' + k)), icon = n.querySelector('.vet-icon');
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', WORDS[kind]);
    if (kind === 'fail' || kind === 'warn') explain(n, kind);
    else if (n.querySelector('.vet-link')) invite(n);
    (kind === 'fail' ? fix : kind === 'warn' ? look : n.matches('.vet-try') ? use : group).push(n);
  }
  const shown = fix.length + look.length + use.length;
  fix = merge(fix).sort((a, b) => /^Unplug/.test(titleOf(b)) - /^Unplug/.test(titleOf(a)));   // that one can't wait
  look = merge(look, [...fix]).slice(fix.length);
  faults = fix.length;
  const order = Object.keys(GROUPS), rank = (g) => (order.indexOf(g) + 1) || 99;
  const rest = [...groups].filter(([, rows]) => rows.length).sort((a, b) => rank(a[0]) - rank(b[0]));
  const folded = rest.reduce((n, [, rows]) => n + rows.length, 0);
  const fold = make('details', '', 'fold'), handle = make('summary');
  handle.append(make('h3', `Everything ${shown ? 'else ' : ''}it checked (${folded})`));
  fold.append(handle);

  const head = $('summary').firstChild, counts = $('summary').lastChild;
  head.textContent = 'What the vet found';
  head.setAttribute('role', 'heading');
  head.setAttribute('aria-level', '2');
  const [, pass, warn, fail, about] = /^(\d+) pass · (\d+) warn · (\d+) fail · (.*)$/.exec(counts.textContent) || [];
  if (about) {                             // the counts stay on top, chip and timing go with the rest
    const notes = folded + shown - pass - warn - fail;
    counts.textContent = [`${pass} passed`, plural(look.length, 'warning'), plural(faults, 'fault'), plural(notes, 'note'), ...(skipped.length ? [`${skipped.length} not tested`] : [])].join(' · ');
    fold.append(make('p', about, 'vet-about'));
  }
  for (const [g, rows] of rest) fold.append(make('h4', GROUPS[g] || g), ...rows);
  checks.replaceChildren(...section('Fix this', fix), ...section('Look at this', look), ...section('Not tested', skipped), ...section('Try this', use), fold);
}

// --- wiring
nameParts();
if (!window.vetRender) {                   // vet.js sets it last, so something it needs is missing
  banner.hidden = false;
  banner.className = 'banner banner-err';
  banner.textContent = 'Check your connection, then reload the page.';
  title.textContent = 'The check-up didn’t load';
  sub.textContent = '';
  $('diagnose').disabled = true;
}
if (!$('unsupported').hidden) document.querySelector('.plug').textContent = 'This browser can’t run the check-up. Use Chrome, Edge or a recent Firefox on a computer.';

const watch = new MutationObserver((records) => {
  const hit = (n) => records.some((r) => r.target === n);
  if (hit($('parts'))) nameParts();
  if (hit(checks)) arrange();
  if (hit(banner)) relay();
  if (hit(hero)) phase();
  if (hit($('heroBarFill'))) countUp();
  if (hit($('copy')) && $('copy').textContent !== 'Copy report') say($('copy').textContent);
  watch.takeRecords();                     // skip the changes made just now
});
for (const n of [$('parts'), checks, banner, $('copy')]) watch.observe(n, { childList: true });
watch.observe(hero, { attributeFilter: ['data-phase'] });
watch.observe($('heroBarFill'), { attributeFilter: ['style'] });

// The check-up can't be interrupted from outside, but a reload lets go of the port and it never
// writes. What was ticked is kept across it, where the browser allows that.
const choices = () => [...document.querySelectorAll('#protocol, #parts input, .options input')];
const key = (n) => n.dataset.part || n.id;
$('stop').addEventListener('click', () => {
  try { sessionStorage.setItem('vet', JSON.stringify(Object.fromEntries(choices().map((n) => [key(n), n.type === 'checkbox' ? n.checked : n.value])))); } catch {}
  location.hash = 'stopped';
  location.reload();
});
if (location.hash === '#stopped') {
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const kept = JSON.parse(sessionStorage.getItem('vet')) || {};
    for (const n of choices()) {
      if (!(key(n) in kept)) continue;
      if (n.type === 'checkbox') n.checked = kept[key(n)]; else n.value = kept[key(n)];
    }
  } catch {}
  banner.hidden = false;
  banner.textContent = 'Nothing was written. Unplug your Sheen and plug it back in to start it again.';
  title.textContent = 'Stopped';
  sub.textContent = '';
  // The message is under the pod, so in a narrow window the pod goes first again.
  hero.classList.add('ran');
  banner.focus({ preventScroll: true });
  // The browser puts a reloaded page back where it was, after this has run.
  addEventListener('load', () => setTimeout(() => banner.scrollIntoView({ block: 'nearest', behavior: 'instant' })));
}
// The choices step aside for the report. This brings them back.
$('change').addEventListener('click', () => { reset(); $('parts').querySelector('input').focus(); });
// The remote test can be switched where it's announced, not only in the options.
for (const [id, on] of [['ir-skip', false], ['ir-keep', true]]) {
  $(id).addEventListener('click', () => {
    $('irTest').checked = on;
    $(on ? 'ir-skip' : 'ir-keep').focus();
  });
}
// A link to a setting opens the panel it's in and goes to it.
document.addEventListener('click', (ev) => {
  const a = ev.target.closest('a[href="#protocol"], a[href="#irTest"]');
  if (!a) return;
  ev.preventDefault();
  const setting = $(a.hash.slice(1));
  setting.closest('details').open = true;
  setting.focus();
});
// vet.js doesn't catch a refused copy
window.addEventListener('unhandledrejection', (ev) => {
  if (document.activeElement !== $('copy')) return;
  ev.preventDefault();
  $('copy').textContent = 'Couldn’t copy';
  setTimeout(() => { $('copy').textContent = 'Copy report'; }, 2500);
});
