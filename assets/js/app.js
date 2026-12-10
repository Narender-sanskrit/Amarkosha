/* सरल संस्कृतम् — Amarakosha dictionary app
   Data: window.AMARA (data/entries.js), generated from the Cologne AMAR data set. */
(function () {
  'use strict';

  var VARNA = ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ऋ', 'ॠ', 'ऌ', 'ए', 'ऐ', 'ओ', 'औ',
               'क', 'ख', 'ग', 'घ', 'ङ', 'च', 'छ', 'ज', 'झ', 'ञ',
               'ट', 'ठ', 'ड', 'ढ', 'ण', 'त', 'थ', 'द', 'ध', 'न',
               'प', 'फ', 'ब', 'भ', 'म', 'य', 'र', 'ल', 'व',
               'श', 'ष', 'स', 'ह'];

  var el = {
    alphabet: document.getElementById('alphabet'),
    q: document.getElementById('q'),
    form: document.getElementById('search-form'),
    clear: document.getElementById('clear-btn'),
    kanda: document.getElementById('kanda'),
    varga: document.getElementById('varga'),
    reset: document.getElementById('reset-btn'),
    count: document.getElementById('count'),
    status: document.getElementById('status'),
    results: document.getElementById('results'),
    scopeNote: document.getElementById('scope-note'),
    scopeCount: document.getElementById('scope-count')
  };

  var data = null;
  var entries = [];
  var INLINE = false;          // true when data is embedded in the page (single-file build)
  var shlokaCache = {};        // varga -> { block id: [lines] }
  var shlokaPending = {};
  var state = { letter: null, q: '', kanda: 'all', varga: 'all' };
  var letterIndex = {};

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Fold a string for search: strip IAST diacritics and common English spellings
  // so "shringara", "sringara" and "śṛṅgāra" all reach the same entry.
  function fold(s) {
    var t = String(s == null ? '' : s).toLowerCase();
    t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');   // ā→a, ṛ→r, ś→s ...
    t = t.replace(/sh/g, 's').replace(/ch/g, 'c').replace(/[tdbgkpj]h/g, function (m) { return m[0]; });
    t = t.replace(/ri/g, 'r').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/aa/g, 'a');
    t = t.replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k');
    return t.replace(/(.)\1+/g, '$1');
  }

  function norm(s) {
    return fold(s);
  }

  function highlight(text, q) {
    var safe = esc(text);
    if (!q) return safe;
    var needle = q.trim();
    if (needle.length < 1) return safe;
    var hay = String(text).toLowerCase();
    var lowNeedle = needle.toLowerCase();
    var out = '';
    var i = 0, at;
    while ((at = hay.indexOf(lowNeedle, i)) !== -1) {
      out += esc(text.slice(i, at)) + '<mark>' + esc(text.slice(at, at + needle.length)) + '</mark>';
      i = at + needle.length;
    }
    out += esc(text.slice(i));
    return out;
  }

  function showStatus(html, isError) {
    el.status.innerHTML = html;
    el.status.hidden = false;
    el.status.classList.toggle('error', !!isError);
  }

  function hideStatus() {
    el.status.hidden = true;
    el.status.innerHTML = '';
    el.status.classList.remove('error');
  }

  function firstLetter(w) {
    return w && w.length ? w.charAt(0) : '';
  }

  function buildAlphabet() {
    var counts = {};
    entries.forEach(function (e) {
      var L = firstLetter(e.h[0].w);
      counts[L] = (counts[L] || 0) + 1;
    });
    letterIndex = counts;
    var html = VARNA.map(function (L) {
      var n = counts[L] || 0;
      return '<button type="button" data-letter="' + L + '" aria-pressed="false"' +
        (n ? '' : ' disabled') +
        ' title="' + esc(L) + (n ? ' — ' + n + ' शब्द' : ' — कोई प्रविष्टि नहीं') + '">' +
        esc(L) + '</button>';
    }).join('');
    el.alphabet.innerHTML = html;
    el.alphabet.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-letter]');
      if (!b || b.disabled) return;
      var L = b.getAttribute('data-letter');
      state.letter = (state.letter === L) ? null : L;
      syncLetters();
      render();
    });
  }

  function syncLetters() {
    Array.prototype.forEach.call(el.alphabet.querySelectorAll('button'), function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-letter') === state.letter));
    });
  }

  function buildFilters() {
    var kandas = {};
    (data.kandas || []).forEach(function (k) { kandas[k.k] = k; });
    var kcount = {};
    entries.forEach(function (e) { kcount[e.k] = (kcount[e.k] || 0) + 1; });
    el.kanda.innerHTML = '<option value="all">सभी काण्ड</option>' +
      Object.keys(kandas).sort().map(function (k) {
        var o = kandas[k];
        var n = kcount[k] || 0;
        return n
          ? '<option value="' + k + '">' + esc(o.n) + ' (' + n + ')</option>'
          : '<option value="' + k + '" disabled>' + esc(o.n) + ' — अभी सम्मिलित नहीं</option>';
      }).join('');
    el.kanda.addEventListener('change', function () {
      state.kanda = el.kanda.value;
      buildVargaOptions();
      render();
    });
    el.varga.addEventListener('change', function () {
      state.varga = el.varga.value;
      render();
    });
    buildVargaOptions();
  }

  function buildVargaOptions() {
    var list = (data.vargas || []).filter(function (v) {
      return state.kanda === 'all' || String(v.k) === String(state.kanda);
    });
    var available = list.filter(function (v) { return v.c > 0; });
    var rest = list.filter(function (v) { return v.c === 0; });
    var opts = ['<option value="all">सभी वर्ग</option>'];
    available.forEach(function (v) {
      opts.push('<option value="' + esc(v.id) + '">' + esc(v.n) + ' (' + v.c + ')</option>');
    });
    rest.forEach(function (v) {
      opts.push('<option value="' + esc(v.id) + '" disabled>' + esc(v.n) + ' — अभी सम्मिलित नहीं</option>');
    });
    el.varga.innerHTML = opts.join('');
    if (state.varga !== 'all' && !available.some(function (v) { return v.id === state.varga; })) {
      state.varga = 'all';
    }
    el.varga.value = state.varga;
  }

  function matches(e, q) {
    if (!q) return true;
    var hay = [e.hi, e.en].join(' ');
    for (var i = 0; i < e.h.length; i++) hay += ' ' + e.h[i].w + ' ' + e.h[i].i;
    hay += ' ' + e.vn + ' ' + e.ve + ' ' + e.ver;
    return norm(hay).indexOf(q) !== -1;
  }

  function relevance(e, q) {
    if (!q) return 0;
    var latin = /^[a-z\u0100-\u024f' ]+$/.test(q);
    var boost = latin ? 25 : 0;
    var best = 0;
    e.h.forEach(function (h) {
      var w = norm(h.w), i = norm(h.i);
      if (w === q) best = Math.max(best, 100);
      else if (w.indexOf(q) === 0) best = Math.max(best, 80);
      else if (w.indexOf(q) !== -1) best = Math.max(best, 60);
      if (i === q) best = Math.max(best, 50 + boost);
      else if (i.indexOf(q) === 0) best = Math.max(best, 40 + boost);
      else if (i.indexOf(q) !== -1) best = Math.max(best, 30 + boost);
    });
    if (best < 20 && norm(e.hi).indexOf(q) !== -1) best = 20;
    if (best < 10 && norm(e.en).indexOf(q) !== -1) best = 10;
    return best;
  }

  function filtered() {
    var q = norm(state.q).trim();
    var list = entries.filter(function (e) {
      if (state.letter && firstLetter(e.h[0].w) !== state.letter) return false;
      if (state.kanda !== 'all' && String(e.k) !== String(state.kanda)) return false;
      if (state.varga !== 'all' && e.v !== state.varga) return false;
      return matches(e, q);
    });
    if (q) {
      list = list
        .map(function (e) { return { e: e, r: relevance(e, q) }; })
        .sort(function (a, b) { return b.r - a.r || a.e.id - b.e.id; })
        .map(function (x) { return x.e; });
    }
    return list;
  }

  function shlokaFor(e) {
    if (INLINE) return e.s || null;
    var block = shlokaCache[e.v];
    if (!block) return null;
    return block[e.sb] || null;
  }

  function loadShlokas(list) {
    if (INLINE) return;
    var need = {};
    list.forEach(function (e) {
      if (!shlokaCache[e.v] && !shlokaPending[e.v]) need[e.v] = 1;
    });
    var keys = Object.keys(need);
    if (!keys.length) return;
    keys.forEach(function (v) { shlokaPending[v] = 1; });
    Promise.all(keys.map(function (v) {
      return fetch('data/shloka/' + v + '.json')
        .then(function (r) { if (!r.ok) throw new Error(v); return r.json(); })
        .then(function (j) { shlokaCache[v] = j; })
        .catch(function () { shlokaCache[v] = {}; })
        .then(function () { delete shlokaPending[v]; });
    })).then(function () { render(); });
  }

  function renderCard(e, q) {
    var primary = e.h[0];
    var syns = e.h.map(function (h, i) {
      return '<button type="button" class="chip" data-word="' + esc(h.w) + '"' +
        (i === 0 ? ' data-current="1"' : '') +
        ' title="' + esc(h.w) + ' — इस शब्द की प्रविष्टियाँ देखें">' +
        esc(h.w) + '<span class="g">' + esc(h.g) + '</span></button>';
    }).join('');

    var hi = e.hi
      ? '<dd class="hi">' + highlight(e.hi, q) + '</dd>'
      : '<dd class="none">हिन्दी अर्थ अभी सम्मिलित नहीं है।</dd>';
    var en = e.en
      ? '<dd class="en" lang="en">' + highlight(e.en, q) + '</dd>'
      : '<dd class="none" lang="en">English gloss not yet added.</dd>';

    var lines = shlokaFor(e);
    var shloka = lines && lines.length
      ? '<div class="shloka"><span class="shloka-label">मूल श्लोक</span>' +
        lines.map(function (line) { return '<p>' + esc(line) + '</p>'; }).join('') + '</div>'
      : '';

    var gLabel = e.gl || primary.gl || '';
    var pos = (e.g === 'ind')
      ? 'अव्यय · indeclinable'
      : 'संज्ञा · noun';

    return '<article class="entry" id="entry-' + e.id + '" lang="sa">' +
      '<div class="entry-head">' +
        '<h3 class="entry-title">' + highlight(primary.w, q) + '</h3>' +
        '<span class="entry-iast" lang="en">' + esc(primary.i) + '</span>' +
        (gLabel && e.g !== 'ind' ? '<span class="pill">' + esc(gLabel) + '</span>' : '') +
        '<span class="pill pill-pos">' + pos + '</span>' +
      '</div>' +
      '<dl class="meanings">' +
        '<div class="meaning"><dt>हिन्दी</dt>' + hi + '</div>' +
        '<div class="meaning"><dt>English</dt>' + en + '</div>' +
      '</dl>' +
      '<div class="syns"><span class="syns-label">पर्यायवाची</span>' + syns + '</div>' +
      shloka +
      '<p class="shloka-ref">' + esc(e.vn) + '<span class="sep">·</span>काण्ड ' + esc(e.k) +
        (e.ver ? '<span class="sep">·</span>श्लोक ' + esc(e.ver) : '') + '</p>' +
      '</article>';
  }

  function render() {
    if (!data) return;
    var q = norm(state.q).trim();
    var list = filtered();

    el.count.innerHTML = list.length
      ? '<strong>' + list.length + '</strong> प्रविष्टियाँ' + (list.length !== entries.length ? ' (कुल ' + entries.length + ')' : '')
      : 'कोई प्रविष्टि नहीं';

    el.clear.hidden = !state.q;

    if (!list.length) {
      el.results.innerHTML = '';
      var msg = state.q
        ? '“' + esc(state.q) + '” के लिए कोई प्रविष्टि नहीं मिली। वर्तनी जाँचें, वर्ण फ़िल्टर हटाएँ, या केवल आरम्भिक अक्षर खोजें।'
        : 'इस चयन में कोई प्रविष्टि उपलब्ध नहीं है। यह प्रारूप अभी केवल प्रथम काण्ड के स्वर्गवर्ग को समेटे है।';
      showStatus('<span class="status-title">कोई शब्द नहीं मिला</span>' + msg +
        '<br><button type="button" class="btn" id="empty-reset">सभी शब्द दिखाएँ</button>');
      var b = document.getElementById('empty-reset');
      if (b) b.addEventListener('click', resetAll);
      return;
    }

    hideStatus();
    el.results.innerHTML = list.map(function (e) { return renderCard(e, q); }).join('');
    loadShlokas(list);
  }

  function resetAll() {
    state = { letter: null, q: '', kanda: 'all', varga: 'all' };
    el.q.value = '';
    el.kanda.value = 'all';
    buildVargaOptions();
    syncLetters();
    render();
    el.q.focus();
  }

  function dataError(msg) {
    showStatus('<span class="status-title">डेटा लोड नहीं हो सका</span>' + msg +
      '<br><button type="button" class="btn" id="retry-btn">पुनः प्रयास करें</button>', true);
    var r = document.getElementById('retry-btn');
    if (r) r.addEventListener('click', function () { location.reload(); });
  }

  function init() {
    showStatus('<span class="status-title">लोड हो रहा है…</span>शब्दकोश की प्रविष्टियाँ लाई जा रही हैं।');

    if (window.AMARA && window.AMARA.entries && window.AMARA.entries.length) {
      INLINE = true;
      boot(window.AMARA);
      return;
    }

    Promise.all([
      fetch('data/manifest.json').then(function (r) { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); }),
      fetch('data/index.json').then(function (r) { if (!r.ok) throw new Error('index ' + r.status); return r.json(); })
    ]).then(function (res) {
      var manifest = res[0], index = res[1];
      if (!index.entries || !index.entries.length) throw new Error('index empty');
      boot({ meta: manifest.meta, kandas: manifest.kandas, vargas: manifest.vargas, entries: index.entries });
    }).catch(function (err) {
      dataError('फ़ाइलें <code>data/manifest.json</code> और <code>data/index.json</code> नहीं पढ़ी जा सकीं (' +
        esc(err.message) + '). यदि आप यह पृष्ठ सीधे फ़ाइल के रूप में खोल रहे हैं तो ब्राउज़र सुरक्षा के कारण डेटा नहीं आएगा — ' +
        'साइट को किसी वेब सर्वर या Cloudflare Pages से खोलें, या एकल-फ़ाइल संस्करण <code>amarakosha-preview.html</code> इस्तेमाल करें।');
    });
  }

  function boot(source) {
    data = source;
    entries = data.entries.slice().sort(function (a, b) { return a.id - b.id; });

    if (data.meta) {
      if (data.meta.version) {
        var stamp = document.getElementById('build-stamp');
        if (stamp) stamp.textContent = data.meta.version + ' · ' + (data.meta.built || '');
      }
      if (el.scopeNote) {
        var vg = (data.vargas || []).filter(function (v) { return v.c > 0; });
        var kn = {};
        vg.forEach(function (v) { kn[v.k] = 1; });
        var knames = (data.kandas || []).filter(function (k) { return kn[k.k]; })
          .map(function (k) { return k.n; });
        el.scopeNote.textContent = knames.join(' · ') + ' — ' + vg.length + ' वर्ग';
      }
      if (el.scopeCount) el.scopeCount.textContent = entries.length + ' प्रविष्टियाँ (प्रारूप)';
    }

    buildAlphabet();
    buildFilters();

    el.form.addEventListener('submit', function (ev) { ev.preventDefault(); });
    var t;
    el.q.addEventListener('input', function () {
      state.q = el.q.value;
      clearTimeout(t);
      t = setTimeout(render, 120);
    });
    el.clear.addEventListener('click', function () {
      el.q.value = '';
      state.q = '';
      el.q.focus();
      render();
    });
    el.reset.addEventListener('click', resetAll);

    el.results.addEventListener('click', function (ev) {
      var chip = ev.target.closest('.chip[data-word]');
      if (!chip) return;
      var w = chip.getAttribute('data-word');
      el.q.value = w;
      state.q = w;
      state.letter = null;
      syncLetters();
      render();
      window.scrollTo({ top: el.results.offsetTop - 90, behavior: 'smooth' });
    });

    document.addEventListener('keydown', function (ev) {
      var tag = (ev.target.tagName || '').toLowerCase();
      if (ev.key === '/' && tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
        ev.preventDefault();
        el.q.focus();
      } else if (ev.key === 'Escape' && document.activeElement === el.q && el.q.value) {
        el.q.value = '';
        state.q = '';
        render();
      }
    });

    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
