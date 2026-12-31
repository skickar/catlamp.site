/* Shared by the main and the Community page: the Web Serial flasher (esptool-js 0.4.1,
   vendored) and the question box (#ask) shown before a flash. */
window.Sheen = (function () {
  'use strict';

  var BOOT_TIP = 'Hold the BOOT button while you plug in USB, let go, then press Flash again.';

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  // Integrity: SHA-256 of the fetched image, hex. Lets the flasher refuse a bin whose
  // bytes don't match the hash pinned in manifest.json or community.json: so a swapped/corrupted image
  // can't be written to hardware even if it was served from this origin.
  async function sha256hex(buf) {
    var dig = await crypto.subtle.digest('SHA-256', buf);
    var b = new Uint8Array(dig), h = '';
    for (var i = 0; i < b.length; i++) h += b[i].toString(16).padStart(2, '0');
    return h;
  }

  function ask(q) {
    var $ = function (id) { return document.getElementById(id); }, d = $('ask');
    $('ask-title').textContent = q.title;
    $('ask-lead').textContent = q.lead;
    $('ask-items').replaceChildren.apply($('ask-items'), (q.items || []).map(function (t) { return el('li', t); }));
    $('ask-warn').textContent = q.warn;
    $('ask-ok').textContent = q.ok;
    d.returnValue = 'no';
    d.showModal();
    return new Promise(function (resolve) {
      d.addEventListener('close', function () { resolve(d.returnValue === 'yes'); }, { once: true });
    });
  }

  // Transmit- and attack-capable builds need a clear "I am allowed to" first.
  function askAuthorized(f) {
    return ask({
      title: 'Are you allowed to use this?',
      lead: f.name + ' is a transmit- and attack-capable tool. Flashing it lets the Sheen:',
      items: f.capabilities,
      warn: 'Only continue if you own, or are explicitly authorized to test, the hardware, networks and radio bands you will point it at. Transmitting against systems you do not own may be illegal.',
      ok: 'I own or am authorized'
    });
  }
  // Someone's own file. One of ours, downloaded earlier, gets the question it has in the catalog
  // (fw, from manifest.json); askOther asks about any other file. f: the catalog entry, or null.
  async function askFile(name, buf, fw, askOther) {
    var hash = await sha256hex(buf);
    var f = fw.find(function (x) { return x.builds.some(function (b) { return b.sha256.toLowerCase() === hash; }); }) || null;
    var yes = !f ? await askOther() : f.gate ? await askAuthorized(f) : await ask({
      title: 'Flash your own file?',
      lead: name + ' (' + (buf.length / 1048576).toFixed(2) + ' MB) will replace what is on your Sheen.',
      warn: 'It matches ' + f.name + ' in our list.',
      ok: 'Flash it'
    });
    return { yes: yes, f: f };
  }

  // A published image: { file, url, sha256 }. Its bytes must match the pinned hash.
  async function download(b, log) {
    log('$ fetch ' + b.file);
    var resp;
    try {
      resp = await fetch(b.url);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      var buf = new Uint8Array(await resp.arrayBuffer());
    } catch (e) { log('!! ' + e.message); throw new Error('The firmware didn\u2019t download. Check your connection and press Flash again.'); }
    log('$ verify sha256 ' + b.file);
    var got = await sha256hex(buf);
    if (got !== b.sha256.toLowerCase()) {
      log('!! expected ' + b.sha256 + ', got ' + got);
      throw new Error('The file that arrived doesn\u2019t match its published hash, so it was stopped. Reload the page and try again.');
    }
    log('   ok: ' + got.slice(0, 16) + '\u2026 matches its published hash');
    return buf;
  }
  // Why someone's own file can't be flashed, or '' when it can. An app-only .bin starts with the
  // same byte as a full image, but only a full image has a partition table (AA 50) after the bootloader.
  function badFile(name, buf) {
    var table = false;
    for (var o = 0x8000; o <= 0x20000; o += 0x1000) table = table || (buf[o] === 0xAA && buf[o + 1] === 0x50);
    return buf[0] === 0xE9 && table && buf.length <= 16 * 1048576 ? ''
      : name + ' isn\u2019t a complete ESP32 build, so nothing was written. Look for a file that ends in .factory.bin and is 16 MB or smaller.';
  }

  // What went wrong, in words that say what to do next. at: port, load, connect or write.
  function explain(at, e) {
    var m = String((e && e.message) || e);
    if (at === 'port') {
      return e && e.name === 'NotFoundError'
        ? 'You didn\u2019t pick a port, so nothing was written. If your Sheen wasn\u2019t in the list, try another cable or USB port, or hold BOOT while you plug it in.'
        : 'The browser couldn\u2019t show the port list: ' + m;
    }
    if (m === 'stopped') return 'Stopped. Nothing was written.' + (at === 'connect' ? ' Unplug your Sheen and plug it back in to start it again.' : '');
    if (at === 'load') return m + ' Nothing was written.';
    if (at === 'write') return 'The write stopped partway. Your Sheen isn\u2019t broken. ' + BOOT_TIP;
    if (/open|in use|busy/i.test(m)) return 'Another app is using your Sheen\u2019s port. Close any other serial monitor or browser tab that uses it, then press Flash again. Nothing was written.';
    return 'Your Sheen didn\u2019t answer, so nothing was written. ' + BOOT_TIP + ' If it still doesn\u2019t, try another cable or USB port.';
  }

  // esptool's ESP32-S3 "boot the app" recipe (RTC_CNTL base 0x60008000): clear the
  // FORCE_DOWNLOAD_BOOT latch, then arm the RTC watchdog to reset the chip. Native-USB S3
  // boards don't reliably boot from a plain RTS hard reset (the latch survives), which left
  // the firmware in download mode after flashing -> the rename step then talked to a dead
  // port. writeReg(addr,value) writes the whole register (mask defaults to all-ones), so
  // OPTION1 -> 0 clears the latch. Bench-proven on the puck (== `write-mem 0x6000812c 0`).
  async function s3ResetToApp(loader) {
    await loader.writeReg(0x6000812c, 0);          // RTC_CNTL_OPTION1: clear FORCE_DOWNLOAD_BOOT
    await loader.writeReg(0x600080b0, 0x50d83aa1); // RTC_CNTL_WDTWPROTECT: unlock
    await loader.writeReg(0x6000809c, 2000);       // RTC_CNTL_WDTCONFIG1: stage-0 timeout
    await loader.writeReg(0x60008098, ((1 << 31) | (5 << 28) | (1 << 8) | 2) >>> 0); // WDTCONFIG0: arm chip reset
    await loader.writeReg(0x600080b0, 0);          // RTC_CNTL_WDTWPROTECT: lock
  }

  // Stop shows until the write starts. After that, stopping would leave half a firmware behind.
  function offerStop(fn) {
    var b = document.getElementById('flash-stop');
    if (!fn && b === document.activeElement) document.getElementById('flash-busy').focus({ preventScroll: true });
    b.hidden = !fn;
    b.onclick = fn;
  }
  function warnUnload(ev) { ev.preventDefault(); }

  // "40%, about 20 seconds left"
  function howFar(pct, since) {
    var s = (Date.now() - since) / 1000, left = Math.ceil(s * (100 - pct) / pct / 5) * 5;
    if (s < 3 || !pct || pct > 99) return pct + '%';
    return pct + '%, about ' + (left > 90 ? Math.ceil(left / 60) + ' minutes' : left + ' seconds') + ' left';
  }

  // job: { name, addr, erase, mac: read the board's MAC, load: async () => Uint8Array }
  // on: { log(line), busy(text, percent, "40%, about 20 seconds left"),
  //       picked: async, once a port is chosen }
  // Gives { ok, mac, error: what to tell the person }.
  async function flash(job, on) {
    var at = 'port', transport = null, since = 0, out = { ok: false, mac: '', error: '' }, log = on.log;
    var halt, halted = new Promise(function (_, no) { halt = function () { no(new Error('stopped')); }; });
    halted.catch(function () {});
    function orStop(p) { return Promise.race([p, halted]); }
    window.addEventListener('beforeunload', warnUnload);
    on.busy('Pick your Sheen in the box your browser just opened.');
    try {
      // Ask for the port first: browsers only show the list right after a click.
      log('$ requesting serial port: pick the Sheen in the browser dialog');
      var port = await navigator.serial.requestPort();
      if (on.picked) await on.picked();

      at = 'load';
      offerStop(halt);
      on.busy('Getting ' + job.name + '\u2026');
      var buf = await orStop(job.load());
      log('   ' + (buf.length / 1048576).toFixed(2) + ' MB loaded');
      try { if (!window.esptooljs) await import('./vendor/esptool-init.js'); }
      catch (e) { log('!! ' + e.message); throw new Error('The flasher didn\u2019t load. Check your connection, reload the page and try again.'); }
      var bin = '';
      for (var i = 0; i < buf.length; i += 32768) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));

      at = 'connect';
      on.busy('Connecting to your Sheen\u2026');
      var T = window.esptooljs;
      transport = new T.Transport(port, true);
      var loader = new T.ESPLoader({ transport: transport, baudrate: 460800, terminal: {
        clean: function () {}, write: function () {},
        writeLine: function (l) {
          var m = /^MAC:\s*([0-9a-f]{2}(?::[0-9a-f]{2}){5})\s*$/i.exec(l || '');
          if (m) out.mac = m[1];
          log('   ' + l);
        }
      } });
      log('$ esptool connect --baud 460800');
      log('   detected: ' + await orStop(loader.main()));
      if (job.mac && !out.mac) { try { out.mac = await loader.chip.readMac(loader); } catch (_) {} }

      at = 'write';
      offerStop(null);
      on.busy(job.erase ? 'Erasing, then writing ' + job.name + '\u2026' : 'Writing ' + job.name + '\u2026');
      if (job.erase) log('   erase-all first (clears any saved Wi-Fi / config)');
      log('$ write-flash 0x' + job.addr.toString(16) + ' ' + job.name);
      await loader.writeFlash({
        fileArray: [{ data: bin, address: job.addr }],
        flashSize: 'keep', flashMode: 'keep', flashFreq: 'keep', eraseAll: job.erase, compress: true,
        reportProgress: function (idx, written, total) {
          var pct = Math.round(written / total * 100);
          since = since || Date.now();
          on.busy('', pct, howFar(pct, since));
        }
      });
      out.ok = true;
      log('   write complete: resetting');
      try {
        await s3ResetToApp(loader);                 // reliable boot on native-USB S3
        log('   reset to app (S3 watchdog)');
      } catch (e) {
        log('   S3 watchdog reset failed (' + ((e && e.message) || e) + '); trying RTS hard reset');
        try { await loader.hardReset(); }
        catch (_) { log('   auto-reset skipped: unplug and replug the Sheen to boot'); }
      }
      log(':: done. purr.');
    } catch (e) {
      log('!! ' + ((e && e.message) || e));
      if (!out.ok) out.error = explain(at, e);
    } finally {
      offerStop(null);
      // Never let a port that won't let go keep the page busy.
      if (transport) await Promise.race([transport.disconnect().catch(function () {}), sleep(3000)]);
      window.removeEventListener('beforeunload', warnUnload);
    }
    return out;
  }

  return { el: el, sleep: sleep, ask: ask, askAuthorized: askAuthorized, askFile: askFile, download: download, badFile: badFile, flash: flash };
})();
