/* The Newsheen page: firmware picker and serial console. The flasher itself is in flasher.js. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var S = window.Sheen, el = S.el, sleep = S.sleep, ask = S.ask;
  var GROUPS = [
    ['ready', 'Works straight away'],
    ['amp', 'Needs an amp and a speaker'],
    ['lora', 'Needs a LoRa radio'],
    ['tools', 'For authorized testing']
  ];
  var HAS_SERIAL = 'serial' in navigator;

  // --- state -----------------------------------------------------------------
  var fw = [];                 // catalog, in the order the page shows it
  var selId = null, selBuild = 0;
  var flashing = false;
  var termText = 'Nothing yet. Flash a firmware, or open the console.';
  var serOn = false, serPort = null, serReader = null, serReading = false, serLoop = null;

  function sel() { return fw.find(function (f) { return f.id === selId; }) || null; }
  function curBuild() { var s = sel(); return (s && s.builds[selBuild]) || null; }
  function show(id, on) { $(id).hidden = !on; }
  // Text from the manifest, with web addresses and the serial console turned into links.
  function linked(tag, text) {
    var n = el(tag);
    text.split(/(https?:\/\/[^\s,]*[^\s,.]|serial console)/).forEach(function (part, i) {
      if (i % 2 === 0) { n.append(part); return; }
      var a = el('a', part);
      if (part === 'serial console') a.href = '#console';
      else { a.href = part; a.target = '_blank'; a.rel = 'noopener'; }
      n.append(a);
    });
    return n;
  }
  function list(tag, items) {
    var n = el(tag);
    (items || []).forEach(function (t) { n.append(linked('li', t)); });
    return n;
  }

  // --- console text ----------------------------------------------------------
  // The flasher and the serial console write to one log.
  function termRender() {
    var pre = $('console-log');
    var atEnd = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
    pre.textContent = termText;
    if (atEnd) pre.scrollTop = pre.scrollHeight;
  }
  function flog(l) { serAppend('\n' + l); }
  function serAppend(t) { termText = (termText + t).slice(-24000); termRender(); }
  // Firmware consoles colour their output with terminal escape codes. This pane shows plain
  // text, so they are dropped; a code cut in two by a read boundary waits for its other half.
  var escCarry = '';
  function plainText(t) {
    t = escCarry + t; escCarry = '';
    var cut = t.lastIndexOf('\x1b');
    if (cut !== -1 && t.length - cut < 24 && !/^\x1b(?:\[[0-9;?]*[ -\/]*[@-~]|[@-Z\\-_])/.test(t.slice(cut))) {
      escCarry = t.slice(cut); t = t.slice(0, cut);
    }
    return t.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b[@-Z\\-_]/g, '');
  }

  // --- picker ----------------------------------------------------------------
  function kind(f) { return f.id.replace('newsheen-', ''); }
  function shortName(f) { return f.name.replace(/ \(.*/, ''); }
  // The name on a cat's belly, sized so its longest word fits.
  function setBelly(node, f) {
    var name = shortName(f);
    var longest = Math.max.apply(null, name.split(' ').map(function (w) { return w.length; }));
    node.textContent = name;
    node.style.setProperty('--fs', Math.min(11.5, 104 / longest).toFixed(1));
  }

  function renderPick() {
    var s = sel();
    if (!s) return;
    var i = fw.indexOf(s), n = fw.length;
    var stage = $('stage'), lit = $('cat-now');
    stage.dataset.state = 'asleep';
    stage.dataset.cat = s.cat;
    stage.dataset.kind = kind(s);
    lit.onload = lit.onerror = function () { if (!flashing) stage.dataset.state = 'awake'; };
    lit.src = 'assets/cats/' + s.cat + '.webp';
    $('cat-fit').setAttribute('href', 'assets/cats/outfits.svg#' + kind(s));
    setBelly($('cat-name'), s);
    [['l2', -2], ['l1', -1], ['r1', 1], ['r2', 2]].forEach(function (p) {
      var f = fw[(i + p[1] + n) % n], nb = document.querySelector('.nb.' + p[0]);
      nb.dataset.id = f.id;
      setBelly(nb.querySelector('.belly'), f);
    });

    $('fw-name').textContent = s.name;
    $('fw-short').textContent = s.short;
    renderFacts();

    show('fw-builds', s.builds.length > 1);
    var rows = $('fw-build-rows');
    rows.replaceChildren();
    s.builds.forEach(function (b, k) {
      var l = el('label'), r = el('input');
      r.type = 'radio'; r.name = 'build'; r.checked = k === selBuild;
      r.addEventListener('change', function () { selBuild = k; renderFacts(); });
      l.append(r, el('span', b.label.charAt(0).toUpperCase() + b.label.slice(1)));
      rows.append(l);
    });

    $('btn-flash').textContent = 'Flash ' + shortName(s);
    $('btn-flash').disabled = !HAS_SERIAL || flashing;

    $('more-what').textContent = 'What ' + shortName(s) + ' does';
    var more = $('fw-more');
    more.replaceChildren(el('p', s.desc));
    (s.notes || []).forEach(function (t) { more.append(el('p', t)); });
    if (s.wiring) more.append(el('h4', 'Wiring the amp to J3'), list('ul', s.wiring));
    if (s.extras) more.append(el('h4', 'Optional extras'), list('ul', s.extras));
    var links = el('p'), src = el('a', 'Source and docs');
    src.href = s.src; src.target = '_blank'; src.rel = 'noopener';
    links.append(src);
    more.append(links);
    $('fw-after').replaceChildren(afterSteps(s));

    document.querySelectorAll('#catalog button').forEach(function (b) {
      if (b.dataset.id === s.id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  // What the chosen build needs and wipes. Builds of one firmware can differ.
  function renderFacts() {
    var s = sel(), b = curBuild(), facts = $('fw-facts');
    facts.replaceChildren();
    [['You need', s.needs], ['It erases', b.erases || s.erases], ['Important', s.before]].forEach(function (r) {
      if (!r[1]) return;
      var dd = el('dd');
      [].concat(r[1]).forEach(function (t) { dd.append(linked('p', t)); });
      facts.append(el('dt', r[0]), dd);
    });
    $('fw-ver').textContent = 'Version ' + (b.ver || s.ver);
  }

  function afterSteps(f) {
    var box = el('div');
    if (f.setupNet) box.append(el('p', 'When the flash finishes, this page shows the name of your Sheen\u2019s own Wi-Fi network: ' + f.setupNet.prefix + ' plus four characters.'), linked('p', f.setupNet.help));
    box.append(list('ol', f.after));
    return box;
  }

  function pick(id) {
    if (flashing) return;
    selId = id; selBuild = 0;
    view(''); show('flash-error', false);
    renderPick();
  }
  // What sits under the cat: the choices (''), the progress ('busy') or the next steps ('done').
  function view(v) {
    $('picker').dataset.view = v;
    show('flash-busy', v === 'busy');
    show('done', v === 'done');
  }
  function step(by) { pick(fw[(fw.indexOf(sel()) + by + fw.length) % fw.length].id); }

  function renderCatalog() {
    var box = $('catalog');
    box.replaceChildren();
    GROUPS.forEach(function (g) {
      var col = el('div', null, 'group ' + g[0]), ul = el('ul');
      col.append(el('h3', g[1]), ul);
      fw.filter(function (f) { return f.group === g[0]; }).forEach(function (f) {
        var li = el('li'), b = el('button');
        b.type = 'button'; b.dataset.id = f.id;
        var mini = el('span', null, 'mini'), img = el('img');
        img.src = 'assets/cats/' + f.cat + '.webp'; img.alt = ''; img.width = 640; img.height = 835; img.loading = 'lazy';
        mini.innerHTML = '<svg viewBox="0 0 300 392" aria-hidden="true"><use href="assets/cats/outfits.svg#' + kind(f) + '"/></svg>';
        mini.prepend(img);
        var text = el('span');
        text.append(el('b', shortName(f)), el('span', f.use));
        b.append(mini, text);
        b.addEventListener('click', function () {
          pick(f.id);
          // Show the cat, and Flash too when that only tucks the ears under the menu.
          var top = $('stage').getBoundingClientRect().top - parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
          var over = $('btn-flash').getBoundingClientRect().bottom - top + 16 - innerHeight;
          scrollBy(0, top + Math.min(Math.max(over, 0), 110));
          $('btn-flash').focus({ preventScroll: true });
        });
        li.append(b); ul.append(li);
      });
      box.append(col);
    });
  }

  // --- flasher ---------------------------------------------------------------
  function busy(text, pct, line) {
    if (text) $('flash-status').textContent = text;
    $('flash-pct').textContent = line || '';
    var bar = $('flash-progress');
    if (pct == null) bar.removeAttribute('value'); else bar.value = pct;
    $('stage').style.setProperty('--sleep', (100 - (pct || 0)) + '%');
  }
  function setFlashing(on) {
    flashing = on;
    view(on ? 'busy' : '');
    // The cat fills with light as the write goes on, so keep it in view with the progress under it.
    if (on) { $('stage').scrollIntoView({ block: 'start' }); $('flash-busy').focus({ preventScroll: true }); }
    ['btn-flash', 'btn-local', 'btn-ser', 'fw-prev', 'fw-next'].forEach(function (id) { $(id).disabled = on; });
    document.querySelectorAll('#catalog button, #fw-build-rows input').forEach(function (n) { n.disabled = on; });
    $('stage').dataset.state = on ? 'writing' : 'awake';
    if (!on) $('stage').style.removeProperty('--sleep');
  }

  // job: see Sheen.flash, plus f: the catalog entry or null, and net: its setup network
  async function flash(job) {
    if (flashing) return;
    var net = (job.f && job.f.setupNet) || job.net || null;
    job.mac = !!net;
    show('flash-error', false);
    setFlashing(true);
    // esptool waits forever on a port the console is still reading, so that closes first.
    var r = await S.flash(job, { log: flog, busy: busy, picked: async function () { if (serOn) await serDisconnect(); } });
    setFlashing(false);
    renderPick();
    if (r.ok) { showDone(job, net, setupNetName(net && net.prefix, r.mac)); return; }
    $('cat-now').onload = null;             // it stays asleep: nothing new is running on it
    $('stage').dataset.state = 'asleep';
    $('flash-error').textContent = r.error;
    show('flash-error', true);
    $('btn-flash').focus();
  }

  async function flashPicked() {
    var f = sel(), b = curBuild();
    if (!f || !b || flashing) return;
    if (f.gate && !await S.askAuthorized(f)) { flog('!! flash cancelled: authorization not confirmed'); return; }
    if (f.gate) flog('   authorization confirmed by user: proceeding');
    flash({ f: f, name: shortName(f), addr: b.addr || 0, erase: !!b.erase, load: function () { return S.download(b, flog); } });
  }

  async function flashFile(ev) {
    var file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file || flashing) return;
    var buf = new Uint8Array(await file.arrayBuffer());
    show('flash-error', false);
    var bad = S.badFile(file.name, buf);
    if (bad) { $('flash-error').textContent = bad; show('flash-error', true); return; }
    var q = await S.askFile(file.name, buf, fw, function () {
      return ask({
        title: 'Flash your own file?',
        lead: file.name + ' (' + (buf.length / 1048576).toFixed(2) + ' MB) will replace what is on your Sheen.',
        warn: 'We can\u2019t check this file. If it doesn\u2019t work afterwards, flash WLEDkitty from this page to restore your Sheen.',
        ok: 'Flash it'
      });
    });
    if (!q.yes) { flog('!! flash cancelled'); return; }
    flash({ f: q.f, net: setupNetForFile(file.name), name: file.name, addr: 0, erase: false, load: async function () { return buf; } });
  }

  // --- after the flash -------------------------------------------------------
  // Some firmware starts a setup network named <prefix><last four characters of the
  // board's MAC>. A manifest entry with setupNet:{prefix, match, help} gets that name
  // worked out from the MAC esptool just read and shown when the flash finishes, so
  // nobody has to hunt for the MAC: line in the log or guess among a room of lamps.
  function setupNetName(prefix, mac) {
    var hex = (mac || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
    if (!prefix || hex.length !== 12) return '';
    return prefix + hex.slice(8);
  }
  // A downloaded image flashed with FLASH CUSTOM .BIN: match it to a catalog entry by file name.
  function setupNetForFile(name) {
    var n = (name || '').toLowerCase();
    for (var i = 0; i < fw.length; i++) {
      var sn = fw[i].setupNet;
      if (sn && sn.match && n.indexOf(sn.match) !== -1) return sn;
    }
    return null;
  }
  function showDone(job, net, netName) {
    var f = job.f, next = $('done-next');
    $('done-title').textContent = (f ? shortName(f) : job.name) + ' is installed';
    show('ap-rename', !!(f && f.apRename));
    $('ap-status').textContent = '';
    show('setup-net', !!netName);
    $('setup-net-name').textContent = netName;
    $('setup-net-help').replaceChildren();
    if (netName) $('setup-net-help').append(linked('span', net.help));
    next.replaceChildren(f ? list('ol', f.after) : el('p', 'Unplug your Sheen and plug it back in to run its new firmware.'));
    view('done');
    $('done').focus({ preventScroll: true });
  }

  // WLEDkitty's serial JSON API accepts {"cfg":{...}} (a Retia patch mirroring the
  // HTTP /json/cfg). We set ap.ssid + reboot so people can tell their lamp apart in
  // the Wi-Fi list by a name they choose, instead of the default WLED-<mac>.
  // A Wi-Fi name holds 32 bytes, so an accented letter or an emoji uses up more than one.
  function sanitizeSsid(v) {
    var chars = Array.from((v || '').replace(/[\u0000-\u001f]/g, '').trim());
    while (new TextEncoder().encode(chars.join('')).length > 32) chars.pop();
    return chars.join('').trim();
  }
  function apStatus(msg) { $('ap-status').textContent = msg; }

  async function setApName(ev) {
    ev.preventDefault();
    var ssid = sanitizeSsid($('ap-name').value);
    if (!ssid) { apStatus('Type a name first.'); $('ap-name').focus(); return; }
    $('btn-ap-set').disabled = true;

    var port = null, reader = null, writer = null, buf = '', reading = true;
    var dec = new TextDecoder(), enc = new TextEncoder();
    async function waitFor(re, ms) {
      for (var t0 = Date.now(); Date.now() - t0 < ms; await sleep(80)) if (re.test(buf)) return true;
      return false;
    }
    try {
      apStatus('Pick your Sheen again in the box your browser just opened. It has just rebooted.');
      flog('$ naming your lamp: pick the Sheen in the serial dialog');
      port = await navigator.serial.requestPort();
      if (serOn) await serDisconnect();
      await port.open({ baudRate: 115200 });
      reader = port.readable.getReader();
      writer = port.writable.getWriter();
      (async function () { try { while (reading) { var r = await reader.read(); if (r.done) break; if (r.value) buf += dec.decode(r.value, { stream: true }); } } catch (_) {} })();

      // WLED answers a single 'v' with "WLED <version>". Retry while it finishes booting.
      apStatus('Waiting for the lamp to finish booting\u2026');
      var ready = false;
      for (var i = 0; i < 16 && !ready; i++) {
        try { await writer.write(enc.encode('v\n')); } catch (_) {}
        ready = await waitFor(/WLED/i, 600);
      }
      flog(ready ? '   lamp is up: ' + (buf.match(/WLED[^\r\n]*/i) || ['WLED'])[0] : '   no serial reply (some builds are silent): sending anyway');

      buf = '';
      flog('$ set Wi-Fi name -> "' + ssid + '" and reboot');
      await writer.write(enc.encode(JSON.stringify({ cfg: { ap: { ssid: ssid }, rb: true } }) + '\n'));
      var ok = await waitFor(/success/i, 2500);

      if (ok) {
        apStatus('Done. Your lamp is rebooting as Wi-Fi \u201c' + ssid + '\u201d. The password is wled1234.');
        flog('   ok: lamp confirmed. look for "' + ssid + '" in your Wi-Fi list.');
      } else if (ready) {
        apStatus('Sent. Look for Wi-Fi \u201c' + ssid + '\u201d with the password wled1234. If it isn\u2019t there in 15 seconds, press Set the name again.');
        flog('   sent (no success line seen): check your Wi-Fi list for "' + ssid + '".');
      } else {
        apStatus('The lamp didn\u2019t answer. Press Set the name again and pick your Sheen\u2019s port, not another device.');
        flog('   no reply from the lamp: wrong port, or it did not boot.');
      }
    } catch (e) {
      apStatus(e.name === 'NotFoundError' ? 'You didn\u2019t pick a port, so the name wasn\u2019t set.' : 'That didn\u2019t work. Close anything else that uses the port and press Set the name again.');
      flog('!! name-your-lamp: ' + e.message);
    } finally {
      reading = false;
      try { if (reader) await reader.cancel(); } catch (_) {}
      try { if (reader) reader.releaseLock(); } catch (_) {}
      try { if (writer) writer.releaseLock(); } catch (_) {}
      try { if (port) await port.close(); } catch (_) {}
      $('btn-ap-set').disabled = false;
    }
  }

  // --- serial console --------------------------------------------------------
  function setSer(on) {
    serOn = on;
    $('btn-ser').textContent = on ? 'Close the console' : 'Open the console';
    $('ser-baud').disabled = on;
    $('btn-ser-send').disabled = !on;
  }

  async function serConnect() {
    try {
      var port = await navigator.serial.requestPort();
      await port.open({ baudRate: parseInt($('ser-baud').value, 10) });
      serPort = port; serReading = true; escCarry = '';
      setSer(true);
      flog(':: connected @ ' + $('ser-baud').value + ' baud\n');
      serLoop = serRead(port);
      await serLoop;
      if (serOn) { try { await port.close(); } catch (_) {} serPort = null; setSer(false); flog(':: your Sheen was unplugged'); }
    } catch (e) {
      setSer(false);
      flog(e.name === 'NotFoundError' ? ':: no port picked' : '!! ' + e.message + ' (is another app using the port?)');
    }
  }
  async function serRead(port) {
    var dec = new TextDecoder();
    while (port.readable && serReading) {
      serReader = port.readable.getReader();
      try {
        for (;;) {
          var r = await serReader.read();
          if (r.done) break;
          if (r.value) serAppend(plainText(dec.decode(r.value, { stream: true })));
        }
      } catch (_) {} finally { serReader.releaseLock(); }
    }
  }
  async function serDisconnect() {
    var port = serPort;
    serReading = false; serPort = null;
    setSer(false);
    try { await serReader.cancel(); } catch (_) {}
    await serLoop;                       // the port only closes once the reader has let go
    try { await port.close(); } catch (_) {}
    flog(':: console closed');
  }

  async function serSendLine(ev) {
    ev.preventDefault();
    var t = $('ser-in').value;
    if (!t || !serPort || !serPort.writable) return;
    try {
      var w = serPort.writable.getWriter();
      try { await w.write(new TextEncoder().encode(t + '\n')); } finally { w.releaseLock(); }
      serAppend('\n> ' + t + '\n');   // own line: a console that echoes the command then starts on the next one
      $('ser-in').value = '';
    } catch (e) { flog('!! ' + e.message); }
  }

  // --- start -----------------------------------------------------------------
  function loadCatalog() {
    fetch('manifest.json').then(function (r) { return r.json(); }).then(function (m) {
      var order = GROUPS.map(function (g) { return g[0]; });
      fw = m.firmware.slice().sort(function (a, b) { return order.indexOf(a.group) - order.indexOf(b.group); });
      selId = fw[0].id;
      renderCatalog();
      renderPick();
    }).catch(function (e) {
      flog('!! failed to load manifest.json: ' + e.message);
      var again = el('button', 'Try again', 'link');
      again.type = 'button';
      again.addEventListener('click', loadCatalog);
      $('fw-short').replaceChildren('The firmware list didn\u2019t load. ', again);
    });
  }

  document.querySelectorAll('.nb').forEach(function (nb) {
    var img = el('img'); img.src = 'assets/cats/asleep.webp'; img.alt = ''; img.width = 640; img.height = 835;
    nb.append(img, el('span', '', 'belly'));
    nb.addEventListener('click', function () { if (nb.dataset.id) pick(nb.dataset.id); });
  });

  // The still picture stays until the 3D lamp is drawing, and for good where it can't.
  var frame = document.querySelector('#lamp iframe');
  function lampReady() {
    var d = frame.contentDocument;
    if (!d || !d.querySelector('canvas') || !d.getElementById('error').hidden || $('lamp').matches('.live')) return;
    $('lamp').classList.add('live');
    // The hero is lit by the lamp, so it follows the lamp's colour. That changes slowly, and each
    // change repaints the light, so a few times a second and only in view is enough.
    d.body.classList.add('unlit');
    setInterval(function () {
      if (document.hidden || $('top').getBoundingClientRect().bottom < 0) return;
      $('top').style.setProperty('--lamp', d.getElementById('stage').style.getPropertyValue('--glow') || '#ff438e');
    }, 200);
  }
  frame.addEventListener('load', lampReady);
  lampReady();

  show('no-serial', !HAS_SERIAL);
  $('btn-ser').disabled = $('btn-local').disabled = !HAS_SERIAL;
  $('btn-flash').addEventListener('click', flashPicked);
  $('fw-prev').addEventListener('click', function () { step(-1); });
  $('fw-next').addEventListener('click', function () { step(1); });
  $('btn-local').addEventListener('click', function () { $('fw-file').click(); });
  $('fw-file').addEventListener('change', flashFile);
  $('ap-form').addEventListener('submit', setApName);
  $('done-again').addEventListener('click', function () { view(''); $('btn-flash').focus(); });
  document.addEventListener('click', function (ev) { if (ev.target.closest('a[href="#console"]')) $('console').open = true; });
  $('btn-ap-skip').addEventListener('click', function () { show('ap-rename', false); $('done').focus(); });
  $('btn-ser').addEventListener('click', function () { if (serOn) serDisconnect(); else serConnect(); });
  $('btn-ser-clear').addEventListener('click', function () { termText = ''; termRender(); });
  $('ser-form').addEventListener('submit', serSendLine);
  setSer(false);
  termRender();
  loadCatalog();
})();
