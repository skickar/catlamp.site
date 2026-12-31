/* Community projects: untested firmware from community.json. The flasher is in ../flasher.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var S = window.Sheen, el = S.el;
  var HAS_SERIAL = 'serial' in navigator;
  var flashing = false, logText = '';
  var PLUG = HAS_SERIAL ? 'Plug your Sheen into this computer first, with a USB-C cable that carries data.'
    : 'This browser can\u2019t flash. Use Chrome, Edge or a recent Firefox on a computer.';
  var ERASES = 'the current firmware, and maybe saved settings like Wi-Fi';
  // Colours for projects that don't name one.
  var CATS = ['pink', 'blue', 'yellow', 'green', 'purple', 'orange', 'mint', 'magenta', 'lime', 'cream'];

  function log(l) {
    logText = (logText + l + '\n').slice(-24000);
    var pre = $('console-log'); pre.textContent = logText; pre.scrollTop = pre.scrollHeight;
  }
  function link(text, href) {
    var a = el('a', text); a.href = href;
    if (/^http/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }

  // One row per project. Opening it shows the cat, what it needs and the Flash button.
  function project(p, n) {
    var row = el('details', null, 'project'), head = el('summary'), body = el('div', null, 'body'), box = el('div', null, 'pick');
    var cat = '../assets/cats/' + (p.cat || CATS[n % CATS.length]) + '.webp';
    function picture(cls, srcs) {
      var pic = el('span', null, cls);
      srcs.forEach(function (src, i) {
        var img = el('img', null, i ? 'lit' : 'dim');
        img.src = src; img.alt = ''; img.width = 640; img.height = 835; img.loading = 'lazy';
        pic.append(img);
      });
      if (p.outfit) {
        pic.insertAdjacentHTML('beforeend', '<svg class="fit" viewBox="0 0 300 392" aria-hidden="true"><use/></svg>');
        pic.querySelector('use').setAttribute('href', '../assets/cats/outfits.svg#' + p.outfit);
      }
      return pic;
    }
    row.id = p.id;
    row.name = 'project';                 // opening one closes the others
    row.open = n === 0;
    var title = el('span', null, 'title'), meta = el('span', null, 'meta');
    title.append(el('h3', p.name), el('span', p.short));
    meta.append(el('span', p.kit || 'No extra parts', 'kit'), el('span', 'by ' + (p.author || 'anonymous'), 'by'));
    head.append(picture('mini', [cat]), title, meta);
    head.addEventListener('click', function (ev) {
      if (flashing) { ev.preventDefault(); return; }
      // A row closing above this one would push it off the screen, and one low down opens below it.
      row.addEventListener('toggle', function () {
        if (row.open) row.scrollIntoView({ block: row.offsetHeight < innerHeight - 100 ? 'nearest' : 'start', behavior: 'instant' });
      }, { once: true });
    });

    var facts = el('dl', null, 'facts');
    [['You need', p.needs], ['It erases', 'T' + ERASES.slice(1)], ['Important', p.before]].forEach(function (r) {
      if (r[1]) facts.append(el('dt', r[0]), el('dd', r[1]));
    });
    var go = el('button', 'Flash ' + p.name.replace('Newsheen ', ''), 'btn');
    go.type = 'button'; go.disabled = !HAS_SERIAL;
    var line = el('div', null, 'flash-row'), about = el('div', null, 'about-it'), links = el('p', null, 'links');
    line.append(go);
    p.desc.forEach(function (t) { about.append(el('p', t)); });
    about.append(el('p', (p.about ? p.about + ' ' : '') + (p.submitted ? 'Submitted ' + p.submitted + '.' : ''), 'fine'));
    links.append(link('Source and docs', p.source));
    if (p.release) links.append(link('Release', p.release));
    if (p.authorUrl) links.append(link('More by ' + p.author, p.authorUrl));
    var copy = el('button', 'Copy link', 'link');
    copy.type = 'button';
    copy.addEventListener('click', async function () {
      var url = location.href.split('#')[0] + '#' + p.id;
      try { await navigator.clipboard.writeText(url); copy.textContent = 'Link copied'; }
      catch (e) { history.replaceState(null, '', url); copy.textContent = 'Couldn\u2019t copy. The link is in the address bar.'; }
      $('say').textContent = copy.textContent;
      setTimeout(function () { copy.textContent = 'Copy link'; }, 2500);
    });
    links.append(copy);
    box.append(about, facts, line, el('p', PLUG, 'fine'), links);
    body.append(picture('pic pal', ['../assets/cats/asleep.webp', cat]), box);
    row.append(head, body);
    go.addEventListener('click', async function () {
      if (await untested(p.name, p.needs && 'You need: ' + p.needs + '.')) flash(row, box, go, { name: p.name, addr: p.addr || 0, after: p.after, source: p.source, load: function () { return S.download(p, log); } });
    });
    return row;
  }

  // Asked before EVERY flash on this page: nothing here is tested.
  async function untested(name, needs) {
    if (flashing) return false;
    var yes = await S.ask({
      title: 'Flash an untested build?',
      lead: name + ' hasn\u2019t been tested or verified like the official firmware. It may not boot, may misbehave, or may need manual recovery (hold BOOT while you plug in USB).',
      items: (needs ? [needs] : []).concat('It replaces ' + ERASES + '.'),
      warn: 'Continue only if you own this Sheen and accept that risk.',
      ok: 'I understand, flash it'
    });
    if (!yes) log('!! flash cancelled');
    return yes;
  }

  function show(id) { ['flash-busy', 'flash-error', 'done'].forEach(function (x) { $(x).hidden = x !== id; }); }
  // One panel shows progress, errors and next steps. It moves to whichever project needs it,
  // and the project it leaves gets its own details back.
  function movePanel(box) {
    var old = $('panel').closest('.pick');
    if (old) old.dataset.view = '';
    box.insertBefore($('panel'), box.querySelector('.flash-row'));
    $('panel').hidden = false;
  }
  function fail(text) {
    var p = el('p', text + ' ');
    p.append(link('More help', '#stuck'));
    $('flash-error').replaceChildren(p);
    if (/BOOT/.test(text)) $('flash-error').append($('stuck').querySelector('img').cloneNode());
    show('flash-error');
  }
  // "Follow the [guide], then open http://4.3.2.1." with the words in brackets and the address as links
  function linked(tag, text, href) {
    var n = el(tag);
    text.split(/(\[.+?\]|https?:\/\/[^\s,]*[^\s,.])/).forEach(function (t, i) {
      n.append(i % 2 === 0 ? t : t[0] === '[' ? link(t.slice(1, -1), href) : link(t, t));
    });
    return n;
  }
  // Nothing else can be opened or pressed during a write.
  function lock(on) {
    flashing = on;
    document.querySelectorAll('#projects button:not(#panel button)').forEach(function (b) { b.disabled = on; });
    document.querySelectorAll('.project > summary').forEach(function (s) { s.setAttribute('aria-disabled', on); });
  }
  async function flash(row, box, go, job) {
    lock(true);
    movePanel(box);
    show('flash-busy');
    box.dataset.view = 'busy'; row.dataset.state = 'writing';
    row.scrollIntoView({ block: 'nearest' });
    $('flash-busy').focus({ preventScroll: true });
    job.erase = false;
    var r = await S.flash(job, { log: log, busy: function (text, pct, line) {
      if (text) $('flash-status').textContent = text;
      $('flash-pct').textContent = line || '';
      if (pct == null) $('flash-progress').removeAttribute('value'); else $('flash-progress').value = pct;
      row.style.setProperty('--sleep', (100 - (pct || 0)) + '%');
    } });
    lock(false);
    row.dataset.state = r.ok ? 'awake' : 'asleep';
    if (!r.ok) { box.dataset.view = ''; fail(r.error); go.focus(); return; }
    box.dataset.view = 'done';
    $('done-title').textContent = job.name + ' is installed';
    var steps = (job.after || ['Unplug your Sheen and plug it back in to run its new firmware.']).map(function (t) { return linked('li', t, job.source); });
    $('done-next').replaceChildren.apply($('done-next'), steps);
    $('done-again').textContent = job.source ? 'Back to the project' : 'Done';
    show('done');
    $('done-again').onclick = function () { box.dataset.view = ''; $('panel').hidden = true; go.focus(); };
    $('done').focus({ preventScroll: true });
  }

  async function ownFile(ev) {
    var file = ev.target.files && ev.target.files[0], box = $('own'), go = $('btn-local');
    ev.target.value = '';
    if (!file || flashing) return;
    var buf = new Uint8Array(await file.arrayBuffer()), bad = S.badFile(file.name, buf);
    if (bad) { movePanel(box); fail(bad); return; }
    // An official file keeps its own question here too, so without the catalog nothing is flashed.
    var fw;
    try { fw = (await (await fetch('../manifest.json')).json()).firmware; }
    catch (e) {
      log('!! failed to load manifest.json: ' + e.message);
      movePanel(box); fail('This file couldn\u2019t be checked against the official firmware, so nothing was written. Check your connection and try again.');
      return;
    }
    var q = await S.askFile(file.name, buf, fw, function () { return untested(file.name + ' (your own file)'); });
    if (q.yes) flash(box, box, go, { name: q.f ? q.f.name.replace(/ \(.*/, '') : file.name, addr: 0, after: q.f && q.f.after, load: async function () { return buf; } });
  }

  // A link to a project (community/#rgbtastic) or to something in a closed panel opens it.
  function open(hash) {
    var to = document.getElementById(hash.slice(1)), box = to && to.closest('details');
    if (!box || flashing && box.matches('.project')) return null;
    box.open = true;
    return to;
  }
  function openLinked() {
    var to = open(location.hash);
    if (to) to.scrollIntoView();
  }

  // What works on the lamp as it ships comes first.
  function stockFirst(list) { return list.filter(function (p) { return !p.kit; }).concat(list.filter(function (p) { return p.kit; })); }
  function load(retry) {
    if (retry) { $('list').replaceChildren(el('p', 'Loading the projects\u2026', 'lead')); $('list').focus(); }
    fetch('community.json').then(function (r) { return r.json(); }).then(function (m) {
      $('list').replaceChildren.apply($('list'), m.images.length ? stockFirst(m.images).map(project) : [el('p', 'No community projects yet. Send in the first one below.', 'lead')]);
    }).catch(function (e) {
      log('!! failed to load community.json: ' + e.message);
      var again = el('button', 'Try again', 'link'), p = el('p', retry ? 'The project list still didn\u2019t load. Check your connection. ' : 'The project list didn\u2019t load. ', 'lead');
      again.type = 'button';
      again.addEventListener('click', function () { load(true); });
      p.append(again);
      $('list').replaceChildren(p);
      $('say').textContent = p.firstChild.textContent;
      if (retry) again.focus();
    }).finally(function () { $('list').removeAttribute('aria-busy'); openLinked(); });
  }

  $('no-serial').hidden = HAS_SERIAL;
  $('own-plug').textContent = PLUG;
  window.addEventListener('hashchange', openLinked);
  document.addEventListener('click', function (ev) { var a = ev.target.closest('a[href^="#"]'); if (a) open(a.hash); });
  $('btn-local').disabled = !HAS_SERIAL;
  $('btn-local').addEventListener('click', function () { $('c-file').click(); });
  $('c-file').addEventListener('change', ownFile);
  load();
})();
