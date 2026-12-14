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
    scopeCount: document.getElementById('scope-count'),
    modal: document.getElementById('word-modal'),
    modalWord: document.getElementById('word-modal-word'),
    modalIast: document.getElementById('word-modal-iast'),
    modalBody: document.getElementById('word-modal-body'),
    modalBack: document.getElementById('word-modal-back'),
    modalClose: document.getElementById('word-modal-close')
  };

  var data = null;
  var entries = [];
  var INLINE = false;          // true when data is embedded in the page (single-file build)
  var shlokaCache = {};        // varga -> { block id: [lines] }
  var shlokaPending = {};
  var state = { letter: null, q: '', kanda: 'all', varga: 'all', limit: 40 };
  var PAGE = 40;   // cards rendered at a time (keeps the page responsive)

  // kanda-wise lazy loading: only the first kanda is fetched at start
  var loadedK = {};            // kanda number -> true
  var loadingK = {};           // kanda number -> promise
  var kandaFiles = {};         // kanda number -> true (available on server)
  var kandaUrl = 'data/index/k%s.json';
  var letterIndex = {};
  var alphabetBound = false;   // click handler attached once
  var wordIndex = {};          // headword (Devanagari) -> [entry ids]
  var byId = {};               // entry id -> entry
  var modalStack = [];         // words visited in the detail card
  var modalWord = null;        // word currently shown in the detail card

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

  // Consonant skeleton — a last-resort match so "tulsi" finds "tulasī",
  // "kela" finds nothing but "nimbu" still reaches "nimbū".
  function skeleton(s) {
    return fold(s).replace(/[aeiou]/g, '');
  }

  function skeletonHit(e, sq) {
    if (sq.length < 2) return false;
    var words = [];
    for (var i = 0; i < e.h.length; i++) { words.push(e.h[i].w, e.h[i].i); }
    words.push(e.hi, e.en);
    for (var j = 0; j < words.length; j++) {
      var parts = String(words[j] || '').split(/[^\p{L}]+/u);
      for (var k = 0; k < parts.length; k++) {
        if (parts[k] && skeleton(parts[k]) === sq) return true;
      }
    }
    return false;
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
        ' title="' + esc(L) + (n ? ' — ' + n + ' शब्द' : '') + '">' +
        esc(L) + '</button>';
    }).join('');
    el.alphabet.innerHTML = html;
    syncLetters();
    if (alphabetBound) return;
    alphabetBound = true;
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
    // counts come from the manifest, so lazy-loaded kandas still show their totals
    var kcount = {};
    (data.vargas || []).forEach(function (v) {
      kcount[v.k] = (kcount[v.k] || 0) + (v.c || 0);
    });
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
      state.limit = PAGE;
      if (state.kanda !== 'all') {
        loadKanda(state.kanda).then(function () { buildVargaOptions(); render(); });
      } else {
        buildVargaOptions();
        render();
      }
    });
    el.varga.addEventListener('change', function () {
      state.varga = el.varga.value;
      state.limit = PAGE;
      var pick = (data.vargas || []).filter(function (v) { return v.id === state.varga; })[0];
      if (pick && !loadedK[String(pick.k)]) {
        showStatus('<span class="status-title">वर्ग लोड हो रहा है…</span>' + esc(pick.n));
        loadKanda(pick.k).then(function () {
          hideStatus();
          buildVargaOptions();
          render();
        });
      } else {
        render();
      }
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

  // Meaning fields are matched word by word, so "lion" does not match "pavilion".
  function wordHit(text, q) {
    var parts = String(text == null ? '' : text).toLowerCase().split(/[^a-z\u0900-\u097F]+/);
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] && parts[i].indexOf(q) === 0) return true;
    }
    return false;
  }

  // Score a meaning field: an exact word beats a mere prefix, and a short gloss
  // ("A wife") beats a long one ("Sacī, wife of Indra"), so the defining entry wins.
  function meaningScore(text, q) {
    var words = String(text == null ? '' : text).toLowerCase()
      .split(/[^a-z\u0900-\u097F]+/).filter(Boolean);
    var exact = false, prefix = false;
    for (var i = 0; i < words.length; i++) {
      if (words[i] === q) { exact = true; break; }
      if (words[i].indexOf(q) === 0) prefix = true;
    }
    if (!exact && !prefix) return 0;
    var bonus = Math.max(0, 4 - Math.floor(words.length / 3));
    return (exact ? 12 : 8) + bonus;
  }

  function matches(e, q) {
    if (!q) return true;
    var hay = '';
    for (var i = 0; i < e.h.length; i++) hay += ' ' + e.h[i].w + ' ' + e.h[i].i;
    hay += ' ' + e.vn + ' ' + e.ve + ' ' + e.ver;
    if (norm(hay).indexOf(q) !== -1) return true;
    if (wordHit(e.hi, q) || wordHit(e.en, q)) return true;
    return skeletonHit(e, skeleton(q));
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
    best = Math.max(best, meaningScore(e.hi, q), meaningScore(e.en, q));
    if (best === 0 && skeletonHit(e, skeleton(q))) best = 5;
    return best;
  }

  // The headword inside an entry that the query actually hit, so the card can be
  // titled with the word the user searched for instead of the entry's first word.
  function matchedWord(e, q) {
    if (!q) return null;
    var prefix = null, sub = null;
    for (var i = 0; i < e.h.length; i++) {
      var w = norm(e.h[i].w), it = norm(e.h[i].i);
      if (w === q || it === q) return e.h[i].w;
      if (!prefix && (w.indexOf(q) === 0 || it.indexOf(q) === 0)) prefix = e.h[i].w;
      if (!sub && (w.indexOf(q) !== -1 || it.indexOf(q) !== -1)) sub = e.h[i].w;
    }
    return prefix || sub;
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
    })).then(function () { render(); if (modalWord) renderModal(); });
  }

  var VY_KIND = { paramparik: 'परम्परागत निरुक्ति', vigraha: 'सामान्य विग्रह' };

  // Only the derivation of the word actually being displayed.
  function vyForWord(e, word) {
    if (!e.vy || !e.vy.length || !word) return [];
    return e.vy.filter(function (v) { return v.w === word; });
  }

  function vyItems(e, word) {
    var list = vyForWord(e, word);
    if (!list.length) return '';
    return list.map(function (v) {
      return '<li><b>' + esc(v.w) + '</b> — ' + esc(v.t) +
        ' <span class="vy-kind">' + (VY_KIND[v.k] || esc(v.k)) + '</span></li>';
    }).join('');
  }

  function vyBlock(e, word) {
    if (!vyForWord(e, word).length) return '';
    return '<div class="vy"><span class="vy-label">व्युत्पत्ति</span>' +
      '<ul class="vy-list">' + vyItems(e, word) + '</ul></div>';
  }

  function renderCard(e, q, activeWord) {
    var primary = e.h[0];
    if (activeWord) {
      for (var k = 0; k < e.h.length; k++) {
        if (e.h[k].w === activeWord) { primary = e.h[k]; break; }
      }
    }
    var syns = e.h.map(function (h, i) {
      var isCurrent = activeWord ? (h.w === activeWord) : (i === 0);
      return '<button type="button" class="chip" data-word="' + esc(h.w) + '"' +
        (isCurrent ? ' data-current="1"' : '') +
        ' title="' + esc(h.w) + ' — अर्थ, पर्यायवाची और श्लोक देखें">' +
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
      '</dl>' + vyBlock(e, primary.w) +
      (e.v === 'nAnArTavargaH'
        ? '<div class="multi-hint"><span class="pill pill-multi">अनेकार्थ</span>' +
          '<button type="button" class="btn btn-multi" data-word="' + esc(primary.w) + '">सभी अर्थ देखें</button></div>'
        : '') +
      '<div class="syns"><span class="syns-label">पर्यायवाची</span>' + syns + '</div>' +
      shloka +
      '<p class="shloka-ref">' + esc(e.vn) + '<span class="sep">·</span>काण्ड ' + esc(e.k) +
        (e.ver ? '<span class="sep">·</span>श्लोक ' + esc(e.ver) : '') + '</p>' +
      '</article>';
  }

  function entriesForWord(w) {
    var ids = wordIndex[w] || [];
    var out = [];
    for (var i = 0; i < ids.length; i++) { if (byId[ids[i]]) out.push(byId[ids[i]]); }
    return out;
  }

  function iastForWord(w, list) {
    for (var i = 0; i < list.length; i++) {
      for (var j = 0; j < list[i].h.length; j++) {
        if (list[i].h[j].w === w) return list[i].h[j].i;
      }
    }
    return '';
  }

  // Detail card for one headword — meaning, synonyms, verse and reference.
  function renderModalCard(e, activeWord) {
    var word = activeWord || (e.h[0] && e.h[0].w) || '';
    var head = null;
    for (var i = 0; i < e.h.length; i++) { if (e.h[i].w === word) { head = e.h[i]; break; } }
    if (!head) head = e.h[0] || { w: word, i: '', g: '' };

    var gLabel = e.gl || head.gl || '';
    var pills = '';
    if (gLabel && e.g !== 'ind') pills += '<span class="pill">' + esc(gLabel) + '</span>';
    pills += '<span class="pill pill-pos">' + (e.g === 'ind' ? 'अव्यय' : 'संज्ञा') + '</span>';
    pills += '<span class="pill">काण्ड ' + esc(e.k) + '</span>';

    var hi = e.hi ? highlight(e.hi, '') : '<span class="none">हिन्दी अर्थ अभी सम्मिलित नहीं है।</span>';
    var en = e.en ? highlight(e.en, '') : '<span class="none" lang="en">English gloss not yet added.</span>';

    var syns = e.h.map(function (h) {
      return '<button type="button" class="chip" data-word="' + esc(h.w) + '"' +
        (h.w === word ? ' data-current="1"' : '') + '>' + esc(h.w) +
        '<span class="g">' + esc(h.g) + '</span></button>';
    }).join('');

    var lines = shlokaFor(e);
    var verse = lines && lines.length
      ? '<div class="mverse">' + lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>'
      : '<div class="mverse mverse--empty">इस प्रविष्टि का मूल श्लोक अभी सम्मिलित नहीं है।</div>';

    var vargaName = e.vn || '';
    return '<article class="mcard" lang="sa">' +
      '<h3 class="mcard__word">' + esc(word) + '</h3>' +
      '<p class="mcard__iast" lang="en">' + esc(head.i) + '</p>' +
      '<div class="mcard__pills">' + pills + '</div>' +
      '<section class="mcard__sec"><h4>अर्थ <span>meanings</span></h4>' +
        '<dl class="mcard__mean"><div><dt>हिन्दी</dt><dd>' + hi + '</dd></div>' +
        '<div><dt>English</dt><dd lang="en">' + en + '</dd></div></dl></section>' +
      '<section class="mcard__sec"><h4>व्युत्पत्ति <span>derivation</span></h4>' +
        (vyForWord(e, word).length
          ? '<ul class="vy-list">' + vyItems(e, word) + '</ul>' +
            '<p class="vy-note">परम्परागत निरुक्ति = शास्त्रीय परम्परा में प्रचलित; सामान्य विग्रह = समास-विग्रह (सम्पादकीय), किसी टीका से शब्दशः उद्धृत नहीं।</p>'
          : '<p class="mverse mverse--empty">इस शब्द की व्युत्पत्ति अभी सम्मिलित नहीं है।</p>') +
      '</section>' +
      '<section class="mcard__sec"><h4>पर्याय <span>synonyms (click to open)</span></h4>' +
        '<div class="syns">' + syns + '</div></section>' +
      '<section class="mcard__sec"><h4>श्लोक <span>verse</span></h4>' + verse + '</section>' +
      '<section class="mcard__sec"><h4>सन्दर्भ <span>reference</span></h4>' +
        '<div class="mref">' +
          '<div><span>वर्ग</span><b>' + esc(vargaName) + '</b></div>' +
          '<div><span>काण्ड</span><b>' + esc(e.k) + '</b></div>' +
          '<div><span>श्लोक</span><b>' + (e.ver ? esc(e.ver) : '—') + '</b></div>' +
        '</div></section>' +
      '</article>';
  }

  // One word, many meanings (Nanartha-varga): a single card listing every sense.
  function renderSenseGroup(word, list) {
    var head = null;
    for (var hi = 0; hi < (list[0].h || []).length; hi++) {
      if (list[0].h[hi].w === word) { head = list[0].h[hi]; break; }
    }
    if (!head) head = list[0].h[0] || { w: word, i: '' };
    var senses = list.map(function (e, idx) {
      var lines = shlokaFor(e);
      var verse = lines && lines.length
        ? '<div class="sense__verse">' + lines.map(function (l) { return esc(l); }).join(' ') + '</div>'
        : '';
      return '<li class="sense">' +
        '<span class="sense__no">' + (idx + 1) + '</span>' +
        '<div class="sense__body">' +
          '<p class="sense__gloss">' + (e.hi ? esc(e.hi) : '<span class="none">अर्थ अभी सम्मिलित नहीं है — नीचे श्लोक देखें</span>') + '</p>' +
          (e.en ? '<p class="sense__gloss sense__gloss--en" lang="en">' + esc(e.en) + '</p>' : '') +
          verse +
          '<p class="sense__ref">' + esc(e.vn) + ' · श्लोक ' + (e.ver || '—') + '</p>' +
        '</div></li>';
    }).join('');

    return '<article class="mcard mcard--multi" lang="sa">' +
      '<h3 class="mcard__word">' + esc(word) + '</h3>' +
      '<p class="mcard__iast" lang="en">' + esc(head.i) + '</p>' +
      '<div class="mcard__pills"><span class="pill">अनेकार्थ</span>' +
        '<span class="pill pill-pos">' + list.length + ' अर्थ</span>' +
        '<span class="pill">काण्ड ' + esc(list[0].k) + '</span></div>' +
      '<section class="mcard__sec"><h4>अर्थ <span>meanings</span></h4>' +
        '<ol class="senses">' + senses + '</ol></section>' +
      '<section class="mcard__sec"><h4>पर्याय <span>synonyms (click to open)</span></h4>' +
        '<div class="syns">' + (list[0].h || []).map(function (h) {
          return '<button type="button" class="chip" data-word="' + esc(h.w) + '"' +
            (h.w === word ? ' data-current="1"' : '') + '>' + esc(h.w) +
            '<span class="g">' + esc(h.g) + '</span></button>';
        }).join('') + '</div></section>' +
      '</article>';
  }

  function renderModal() {
    if (!el.modal || !modalWord) return;
    var list = entriesForWord(modalWord);
    el.modalWord.textContent = modalWord;
    el.modalIast.textContent = iastForWord(modalWord, list);
    el.modalBack.hidden = modalStack.length === 0;

    if (!list.length) {
      el.modalBody.innerHTML = '<p class="none">इस शब्द की कोई प्रविष्टि नहीं मिली।</p>';
      return;
    }
    var groups = {}, order = [];
    list.forEach(function (e) {
      // the word the reader clicked wins, even if the entry lists it later
      var has = (e.h || []).some(function (h) { return h && h.w === modalWord; });
      var w = has ? modalWord : ((e.h[0] && e.h[0].w) || '');
      if (!groups[w]) { groups[w] = []; order.push(w); }
      groups[w].push(e);
    });
    order.sort(function (a, b) {
      return (a === modalWord ? 0 : 1) - (b === modalWord ? 0 : 1);
    });
    el.modalBody.innerHTML = order.map(function (w) {
      var g = groups[w];
      var allNanartha = g.every(function (e) { return e.v === 'nAnArTavargaH'; });
      if (g.length > 1 && allNanartha) return renderSenseGroup(w, g);
      return g.map(function (e) { return renderModalCard(e, w); }).join('');
    }).join('');
    loadShlokas(list);
  }

  function openWord(w) {
    if (!w || !el.modal) return;
    if (modalWord && modalWord !== w) modalStack.push(modalWord);
    else if (!modalWord) modalStack = [];
    modalWord = w;
    el.modal.hidden = false;
    document.body.classList.add('modal-open');
    renderModal();
    el.modal.querySelector('.word-modal__panel').scrollTop = 0;
    el.modalClose.focus();
  }

  function closeModal() {
    if (!el.modal) return;
    el.modal.hidden = true;
    modalWord = null;
    modalStack = [];
    document.body.classList.remove('modal-open');
  }

  function modalBack() {
    if (!modalStack.length) { closeModal(); return; }
    modalWord = modalStack.pop();
    renderModal();
    el.modal.querySelector('.word-modal__panel').scrollTop = 0;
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
        : 'इस चयन में कोई प्रविष्टि उपलब्ध नहीं है। वर्ण या वर्ग फ़िल्टर हटाकर देखें।';
      showStatus('<span class="status-title">कोई शब्द नहीं मिला</span>' + msg +
        '<br><button type="button" class="btn" id="empty-reset">सभी शब्द दिखाएँ</button>');
      var b = document.getElementById('empty-reset');
      if (b) b.addEventListener('click', resetAll);
      return;
    }

    hideStatus();
    var shown = list.slice(0, state.limit);
    var more = list.length - shown.length;
    el.results.innerHTML = shown.map(function (e) {
      return renderCard(e, q, q ? matchedWord(e, q) : null);
    }).join('') + (more > 0
      ? '<div class="more-wrap"><button type="button" class="btn btn-more" id="more-btn">' +
        'और दिखाएँ (' + more + ' शेष)</button></div>'
      : '');
    loadShlokas(shown);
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

  function addEntries(list) {
    if (!list || !list.length) return;
    list.forEach(function (e) {
      if (byId[e.id]) return;
      byId[e.id] = e;
      entries.push(e);
      (e.h || []).forEach(function (h) {
        if (!h || !h.w) return;
        if (!wordIndex[h.w]) wordIndex[h.w] = [];
        if (wordIndex[h.w].indexOf(e.id) === -1) wordIndex[h.w].push(e.id);
      });
    });
    entries.sort(function (a, b) { return a.id - b.id; });
  }

  function loadKanda(k) {
    k = String(k);
    if (loadedK[k] || !kandaFiles[k]) return Promise.resolve();
    if (loadingK[k]) return loadingK[k];
    loadingK[k] = fetch(kandaUrl.replace('%s', k))
      .then(function (r) { if (!r.ok) throw new Error('kanda ' + k + ' ' + r.status); return r.json(); })
      .then(function (json) {
        addEntries(json.entries || []);
        loadedK[k] = true;
        if (data) data.entries = entries;
        buildAlphabet();
        return true;
      })
      .catch(function () { return false; });
    return loadingK[k];
  }

  function ensureAllKandas() {
    var ps = [];
    Object.keys(kandaFiles).forEach(function (k) {
      if (!loadedK[k]) ps.push(loadKanda(k));
    });
    if (!ps.length) return Promise.resolve();
    return Promise.all(ps);
  }

  function init() {
    showStatus('<span class="status-title">लोड हो रहा है…</span>शब्दकोश की प्रविष्टियाँ लाई जा रही हैं।');

    if (window.AMARA && window.AMARA.entries && window.AMARA.entries.length) {
      INLINE = true;
      boot(window.AMARA);
      return;
    }

    fetch('data/manifest.json')
      .then(function (r) { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); })
      .then(function (manifest) {
        var ks = (manifest.kandas || []).map(function (k) { return String(k.k); });
        if (!ks.length) ks = ['1'];
        return Promise.all(ks.map(function (k) {
          return fetch(kandaUrl.replace('%s', k))
            .then(function (r) { if (!r.ok) throw new Error('kanda ' + k + ' ' + r.status); return r.json(); })
            .then(function (json) { return json.entries || []; });
        })).then(function (parts) {
          var all = [];
          parts.forEach(function (p) { all = all.concat(p); });
          if (!all.length) throw new Error('index empty');
          boot({ meta: manifest.meta, kandas: manifest.kandas, vargas: manifest.vargas, entries: all });
        });
      }).catch(function (err) {
      dataError('फ़ाइलें <code>data/manifest.json</code> और <code>data/index/k*.json</code> नहीं पढ़ी जा सकीं (' +
        esc(err.message) + '). यदि आप यह पृष्ठ सीधे फ़ाइल के रूप में खोल रहे हैं तो ब्राउज़र सुरक्षा के कारण डेटा नहीं आएगा — ' +
        'साइट को किसी वेब सर्वर या Cloudflare Pages से खोलें, या एकल-फ़ाइल संस्करण <code>amarakosha-preview.html</code> इस्तेमाल करें।');
    });
  }

  function boot(source) {
    data = source;
    entries = data.entries.slice().sort(function (a, b) { return a.id - b.id; });

    wordIndex = {};
    byId = {};
    entries.forEach(function (e) {
      byId[e.id] = e;
      (e.h || []).forEach(function (h) {
        if (!h || !h.w) return;
        if (!wordIndex[h.w]) wordIndex[h.w] = [];
        if (wordIndex[h.w].indexOf(e.id) === -1) wordIndex[h.w].push(e.id);
      });
    });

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
      if (el.scopeCount) {
        var total = (data.vargas || []).reduce(function (a, v) { return a + (v.c || 0); }, 0);
        if (!total) total = entries.length;
        el.scopeCount.textContent = total + ' प्रविष्टियाँ · 11,950 से अधिक शब्द';
      }
    }

    buildAlphabet();
    buildFilters();
    render();

    el.form.addEventListener('submit', function (ev) { ev.preventDefault(); });
    var t;
    el.q.addEventListener('input', function () {
      state.q = el.q.value;
      state.limit = PAGE;
      clearTimeout(t);
      t = setTimeout(function () {
        render();
        ensureAllKandas().then(function () { render(); });
      }, 120);
    });
    el.clear.addEventListener('click', function () {
      el.q.value = '';
      state.q = '';
      el.q.focus();
      render();
    });
    el.reset.addEventListener('click', resetAll);

    el.results.addEventListener('click', function (ev) {
      if (ev.target.closest('#more-btn')) {
        state.limit += PAGE;
        render();
        return;
      }
      var multi = ev.target.closest('.btn-multi[data-word]');
      if (multi) { openWord(multi.getAttribute('data-word')); return; }
      var chip = ev.target.closest('.chip[data-word]');
      if (!chip) return;
      openWord(chip.getAttribute('data-word'));
    });

    if (el.modal) {
      el.modalBody.addEventListener('click', function (ev) {
        var chip = ev.target.closest('.chip[data-word]');
        if (!chip) return;
        openWord(chip.getAttribute('data-word'));
      });
      el.modalClose.addEventListener('click', closeModal);
      el.modalBack.addEventListener('click', modalBack);
      el.modal.addEventListener('click', function (ev) {
        if (ev.target.getAttribute && ev.target.getAttribute('data-close')) closeModal();
      });
    }

    document.addEventListener('keydown', function (ev) {
      var tag = (ev.target.tagName || '').toLowerCase();
      if (ev.key === 'Escape' && modalWord) { closeModal(); return; }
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
