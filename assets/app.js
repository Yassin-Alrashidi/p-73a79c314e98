(function () {
  'use strict';

  var COUNT = 21;
  var RATIO = 1684 / 1190;
  var STORE = 'pz_menu_v1';

  var stage = document.getElementById('stage');
  var wrap = document.getElementById('bookWrap');
  var host = document.getElementById('book');
  var counter = document.getElementById('counter');
  var btnPrev = document.getElementById('btnPrev');
  var btnNext = document.getElementById('btnNext');
  var boot = document.getElementById('boot');
  var bar = document.getElementById('bar');
  var pgInput = document.getElementById('pgInput');
  var pgTotal = document.getElementById('pgTotal');
  var sheet = document.getElementById('sheet');
  var sheetTitle = document.getElementById('sheetTitle');
  var sheetBody = document.getElementById('sheetBody');
  var toastEl = document.getElementById('toast');

  function src(i) { return 'pages/' + (i < 9 ? '0' : '') + (i + 1) + '.webp' + (window.__V ? '?v=' + window.__V : ''); }
  var urls = [];
  for (var i = 0; i < COUNT; i++) urls.push(src(i));

  var flip = null;
  var page = 0;
  var sizes = { pw: 370, ph: 524 };
  var prefs = load();

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; }
    catch (e) { return {}; }
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(prefs)); } catch (e) {}
  }
  function marks() { return prefs.marks || (prefs.marks = []); }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.classList.remove('on'); }, 1800);
  }

  function measure() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var landscape = vw / vh > 1.05;
    /* landscape: keep a strip at the foot for the section pill so it never sits on a dish */
    if (landscape) vh -= 58;
    var pw, ph;
    if (landscape) {
      ph = vh; pw = ph / RATIO;
      if (pw * 2 > vw) { pw = vw / 2; ph = pw * RATIO; }
    } else {
      pw = vw; ph = pw * RATIO;
      if (ph > vh) { ph = vh; pw = ph / RATIO; }
    }
    sizes = { pw: Math.floor(pw), ph: Math.floor(ph) };
    wrap.style.width = '';
    wrap.style.height = '';
    wrap.style.transform = landscape ? 'translateY(-29px)' : '';
  }


  /* ---- section rail: the book's printed section headers, in print order ---- */
  var SECTIONS = [
    { ar: 'وجبات', en: 'Meals', p: 1 },
    { ar: 'ساندوتش', en: 'Sandwich', p: 5 },
    { ar: 'مكرونة', en: 'Pasta', p: 9 },
    { ar: 'راب', en: 'Wraps', p: 10 },
    { ar: 'كومبير', en: 'Kumpir', p: 13 },
    { ar: 'بطاطس', en: 'Fries', p: 17 },
    { ar: 'اضافات', en: 'Extras', p: 19 }
  ];
  var rail = document.getElementById('rail'), railBody = document.getElementById('railBody');
  var railPill = document.getElementById('railPill'), railPillTxt = document.getElementById('railPillTxt');
  SECTIONS.forEach(function (s) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'rail-item'; b.setAttribute('data-p', s.p);
    var ar = document.createElement('span'); ar.textContent = s.ar;
    var en = document.createElement('span'); en.className = 'en'; en.textContent = s.en;
    b.appendChild(ar); b.appendChild(en);
    b.addEventListener('click', function () { flipTo(s.p); });
    railBody.appendChild(b);
  });
  function railState() {
    var at = 0;
    for (var i = 0; i < SECTIONS.length; i++) if (page >= SECTIONS[i].p) at = i;
    var items = railBody.children;
    for (var k = 0; k < items.length; k++) items[k].classList.toggle('on', k === at);
    if (railPillTxt) railPillTxt.textContent = SECTIONS[at].ar;
  }
  function railOpen(on) {
    rail.classList.toggle('open', on);
    railPill.classList.toggle('on', on);
    railPill.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) showUI();
  }
  railPill.addEventListener('click', function () { railOpen(!rail.classList.contains('open')); });
  document.addEventListener('pointerdown', function (e) {
    if (rail.classList.contains('open') && !(e.target.closest && e.target.closest('#rail'))) railOpen(false);
  }, true);

  /* jump to a section with real turns, not a snap: up to six quick turns, then the rest */
  function onceFlip(cb) {
    var arr = flip && flip.h && flip.h.flip;
    if (!arr) { cb(); return; }
    var fn = function () { var i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); cb(); };
    arr.push(fn);
  }
  function flipTo(target) {
    if (!flip) return;
    target = Math.max(0, Math.min(COUNT - 1, target));
    if (target === page) { railOpen(false); return; }
    var dir = target > page ? 1 : -1, steps = 0, saved = flip.flippingTime;
    (function step() {
      if (page === target) { flip.flippingTime = saved; railOpen(false); return; }
      if (steps >= 6) { flip.flippingTime = saved; go(target); railOpen(false); return; }
      steps++;
      flip.flippingTime = steps === 1 ? Math.min(saved, 320) : 190;
      onceFlip(step);
      if (dir > 0) flip.flipNext(); else flip.flipPrev();
    })();
  }
  window.__flipTo = flipTo;

  /* ---- per-dish WhatsApp order: the pages are drawn into a canvas, so the
     tap targets live in one overlay pinned over the book, rebuilt for the page on screen ---- */
  var WA = '201153241579';
  var hotData = null, hotLayer = null;
  function waUrl(msg) { return 'https://wa.me/' + WA + '?text=' + encodeURIComponent(msg); }
  function orderMsg(dish, price) {
    var t = 'عايز أطلب: ' + dish;
    if (price.head) t += ' (' + price.head + ')';
    t += ' - ' + price.value.replace(/^LE\.?\s*/, '');
    return t;
  }
  function orderGo(link) {
    var w = window.open(link, '_blank', 'noopener');
    if (!w) location.href = link;
  }
  function ensureLayer() {
    if (hotLayer) return hotLayer;
    hotLayer = document.createElement('div');
    hotLayer.id = 'hotLayer';
    (document.getElementById('bookWrap') || document.getElementById('stage')).appendChild(hotLayer);
    return hotLayer;
  }
  function paintHotspots() {
    var L = ensureLayer();
    L.innerHTML = '';
    if (!hotData) return;
    var spread = window.innerWidth / window.innerHeight > 1.05;
    var halves = spread ? 2 : 1;
    for (var h = 0; h < halves; h++) {
      var idx = spread ? page + h : page;
      var rec = hotData.pages[String(idx + 1)];
      if (!rec || !rec.dishes || !rec.dishes.length) continue;
      rec.dishes.forEach(function (d) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'hotb';
        var bx = Math.max(0, d.box.x), by = Math.max(0, d.box.y);
        var bw = Math.min(1 - bx, d.box.w), bh = Math.min(1 - by, d.box.h);
        b.style.left = ((h / halves + bx / halves) * 100) + '%';
        b.style.top = (by * 100) + '%';
        b.style.width = ((bw / halves) * 100) + '%';
        b.style.height = (bh * 100) + '%';
        b.setAttribute('aria-label', 'اطلب ' + d.name);
        b.innerHTML = '<span class="hotb-tag">اطلب</span>';
        b.addEventListener('pointerdown', function (e) { e.stopPropagation(); }, true);
        b.addEventListener('touchstart', function (e) { e.stopPropagation(); }, true);
        b.addEventListener('click', function (e) {
          e.stopPropagation(); e.preventDefault();
          var picks = d.choices ? d.choices.map(function (c) { return { head: c, value: d.prices[0].value }; }) : d.prices;
          if (picks.length === 1) { orderGo(waUrl(orderMsg(d.name, picks[0]))); return; }
          var h2 = '<div class="sizes">';
          picks.forEach(function (pr) {
            h2 += '<a class="size" href="' + waUrl(orderMsg(d.name, pr)) + '" target="_blank" rel="noopener">'
                + '<b>' + (pr.head || '') + '</b><span>' + pr.value.replace(/^LE\.?\s*/, '') + ' ج</span></a>';
          });
          h2 += '</div><p class="size-note">' + (d.choices ? 'اختار الصوص' : 'اختار الحجم') + '</p>';
          openSheet(d.name, h2);
        });
        L.appendChild(b);
      });
    }
  }
  function loadHotspots() {
    fetch('assets/hotspots.json' + (window.__V ? '?v=' + window.__V : ''))
      .then(function (r) { return r.json(); })
      .then(function (j) { hotData = j; paintHotspots(); })
      .catch(function () { });
  }
  function updateChrome() {
    btnPrev.disabled = page <= 0;
    btnNext.disabled = page >= COUNT - 1;
    counter.textContent = (page + 1) + ' / ' + COUNT;
    if (document.activeElement !== pgInput) pgInput.value = page + 1;
    if (typeof railState === 'function') railState();
    if (hotData) paintHotspots();
    pgTotal.textContent = '/ ' + COUNT;
  }

  function build(tries) {
    measure();
    if (sizes.pw < 40 || sizes.ph < 40) {
      tries = (tries || 0) + 1;
      if (tries < 40) { requestAnimationFrame(function () { build(tries); }); }
      return;
    }
    if (flip) { try { flip.destroy(); } catch (e) {} flip = null; host.innerHTML = ''; }
    /* the canvas turn is the default; ?nogl=1 forces the CSS turn, and any
       device where WebGL is missing or a shader fails drops to CSS silently */
    var opts = {
      width: sizes.pw,
      height: sizes.ph,
      size: 'fixed',
      autoSize: true,
      showCover: true,
      usePortrait: window.innerWidth / window.innerHeight <= 1.05,
      drawShadow: true,
      maxShadowOpacity: 0.45,
      flippingTime: (parseInt((location.search.match(/ft=(\d+)/) || [])[1], 10) || 650),
      swipeDistance: 20,
      mobileScrollSupport: true,
      showPageCorners: false,
      useMouseEvents: window.innerWidth / window.innerHeight <= 1.05,
      disableFlipByClick: true,
      startPage: page
    };
    var useGL = !!(St.PageFlipGL && St.PageFlipGL.supported() && !/[?&]nogl=1/.test(location.search));
    flip = null;
    if (useGL) { try { flip = new St.PageFlipGL(host, opts); } catch (e) { flip = null; } }
    if (!flip) { host.innerHTML = ''; flip = new St.PageFlip(host, opts); }
    window.__flip = flip;
    flip.on('flip', function (e) {
      flipSeq++;
      var prevPage = page;
      page = e.data;
      updateChrome();
      if (rail.classList.contains('open')) railOpen(false);
      if (prevPage !== page) playFlip();
      /* guard: a forward gesture on the last page must not flip backwards */
      if (prevPage === COUNT - 1 && page < prevPage && lastDx < -40 && Date.now() - lastDxT < 1200) {
        setTimeout(function () { go(COUNT - 1); }, 40);
      }
    });
    flip.on('init', function (e) {
      page = e.data.page;
      updateChrome();
      hideBoot();
    });
    var items = [], ready = [];
    for (var k = 0; k < COUNT; k++) {
      var d = document.createElement('div');
      d.className = 'pg';
      var im = document.createElement('img');
      im.src = src(k);
      im.alt = '';
      im.draggable = false;
      im.loading = 'eager';
      im.decoding = 'sync';
      im.width = sizes.pw; im.height = sizes.ph;
      d.appendChild(im);
      host.appendChild(d);
      items.push(d);
      ready.push(im.decode ? im.decode().catch(function () {}) : Promise.resolve());
    }
    /* every page decoded before the engine takes over: a turn must never wait on an image */
    Promise.all(ready).then(function () {
      if (!flip) return;
      flip.loadFromHTML(items);
      paintHotspots();
      if (!window.__lpBound) { window.__lpBound = true; bindLongPress(); }
      updateChrome();
      /* hidden sweep so the first real turn is as light as the rest */
      setTimeout(function () { try { flip.prewarm(); } catch (e) { } }, 30);
    });
  }

  function hideBoot() {
    if (boot.classList.contains('hide')) return;
    boot.classList.add('hide');
    setTimeout(function () { boot.style.display = 'none'; }, 400);
  }

  function go(n) {
    if (!flip) return;
    n = Math.max(0, Math.min(COUNT - 1, n));
    if (n === page) return;
    flip.turnToPage(n);
    page = n;
    updateChrome();
  }
  function next() { if (flip && flip.dragged) return; if (flip && page < COUNT - 1) flip.flipNext('bottom'); }
  function prev() { if (flip && flip.dragged) return; if (flip && page > 0) flip.flipPrev('bottom'); }

  /* ---------- panels ---------- */

  function closeSheet() { sheet.classList.remove('open'); }

  function openSheet(title, html, after) {
    sheetTitle.textContent = title;
    sheetBody.innerHTML = html;
    sheet.classList.add('open');
    if (after) after();
  }

  function thumbsPanel() {
    var h = '<div id="thumbs">';
    for (var i = 0; i < COUNT; i++) {
      h += '<figure data-i="' + i + '"' + (i === page ? ' class="active"' : '') + '>' +
        '<img src="' + src(i) + '" loading="lazy" alt=""><figcaption>' + (i + 1) + '</figcaption></figure>';
    }
    h += '</div>';
    openSheet('PAGES', h, function () {
      var box = document.getElementById('thumbs');
      box.addEventListener('click', function (e) {
        var f = e.target.closest('figure');
        if (!f) return;
        go(+f.dataset.i);
        closeSheet();
      });
      var act = box.querySelector('figure.active');
      if (act) act.scrollIntoView({ block: 'center' });
    });
  }

  function marksPanel() {
    var list = marks().slice().sort(function (a, b) { return a - b; });
    var h = '<div id="marks">';
    if (!list.length) h += '<div class="none">No bookmarks yet.</div>';
    list.forEach(function (n) {
      h += '<div class="m"><span data-i="' + n + '">Page ' + (n + 1) + '</span><button data-del="' + n + '">remove</button></div>';
    });
    h += '</div><button id="marksAdd">Bookmark page ' + (page + 1) + '</button>';
    openSheet('BOOKMARKS', h, function () {
      sheetBody.addEventListener('click', function (e) {
        var del = e.target.closest('[data-del]');
        if (del) {
          prefs.marks = marks().filter(function (x) { return x !== +del.dataset.del; });
          save(); marksPanel(); return;
        }
        var sp = e.target.closest('[data-i]');
        if (sp) { go(+sp.dataset.i); closeSheet(); }
      });
      var add = document.getElementById('marksAdd');
      if (add) add.addEventListener('click', function () {
        if (marks().indexOf(page) === -1) { marks().push(page); save(); toast('Bookmarked page ' + (page + 1)); }
        marksPanel();
      });
    });
  }

  /* ---------- toolbar wiring ---------- */

  document.getElementById('bHome').addEventListener('click', function () { go(0); });
  document.getElementById('bThumbs').addEventListener('click', thumbsPanel);
  document.getElementById('bMark').addEventListener('click', marksPanel);
  document.getElementById('bPrevTop').addEventListener('click', prev);
  document.getElementById('bNextTop').addEventListener('click', next);
  document.getElementById('bSearch').addEventListener('click', searchPanel);
  document.getElementById('bZoom').addEventListener('click', function () { openZoom(page); });
  document.getElementById('bPrint').addEventListener('click', doPrint);
  document.getElementById('bFull').addEventListener('click', toggleFull);
  document.getElementById('bShare').addEventListener('click', doShare);
  var bSpread = document.getElementById('bSpread'), bMore = document.getElementById('bMore'), bHelp = document.getElementById('bHelp');
  if (bSpread) bSpread.addEventListener('click', function () {
    if (!flip) return;
    flip.spread = !flip.spread;
    bSpread.classList.toggle('on', flip.spread);
    fit();
  });
  if (bMore) bMore.addEventListener('click', function () {
    openSheet('المزيد', '<div id="moreList">' +
      '<button type="button" data-a="home">أول صفحة</button>' +
      '<button type="button" data-a="mark">العلامات</button>' +
      '<button type="button" data-a="print">طباعة</button>' +
      '<button type="button" data-a="share">مشاركة</button>' +
      '</div>', function () {
        var L = document.getElementById('moreList');
        if (!L) return;
        L.addEventListener('click', function (e) {
          var b = e.target.closest('button'); if (!b) return;
          var a = b.getAttribute('data-a');
          closeSheet();
          if (a === 'home') go(0);
          else if (a === 'mark') marksPanel();
          else if (a === 'print') doPrint();
          else if (a === 'share') doShare();
        });
      });
  });
  if (bHelp) bHelp.addEventListener('click', function () {
    openSheet('POTELA ZONE', '<p style="margin:0 0 8px">منيو بوتيلا زون — اسحب الورقة أو اضغط على الجنبين لتقليب الصفحات.</p>' +
      '<p style="margin:0;color:#666;font-size:13px">011 532 41 579 — السويس الجديد، ميدان الكسارة</p>');
  });
  /* the reference shows its bars as the book opens, then lets them go */
  setTimeout(function () { if (stage && !stage.classList.contains('ui-hidden')) stage.classList.add('ui-hidden'); }, 2600);
  document.getElementById('bSound').addEventListener('click', function () {
    prefs.sound = !prefs.sound; save(); soundBtn();
    if (prefs.sound) playFlip();
  });
  document.getElementById('sheetClose').addEventListener('click', closeSheet);

  pgInput.addEventListener('change', function () {
    var n = parseInt(pgInput.value, 10);
    if (isNaN(n)) { pgInput.value = page + 1; return; }
    go(n - 1);
  });
  pgInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') pgInput.blur(); });

  btnNext.addEventListener('click', function (e) { e.stopPropagation(); next(); });
  btnPrev.addEventListener('click', function (e) { e.stopPropagation(); prev(); });

  function soundBtn() {
    document.getElementById('bSound').classList.toggle('off', !prefs.sound);
  }

  document.addEventListener('keydown', function (e) {
    if (e.target === pgInput) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(COUNT - 1); }
    else if (e.key === 'Escape') { closeSheet(); closeZoom(); }
  });

  /* chrome floats over the page: shown on tap, gone again after two seconds */
  var uiTimer;
  function hideUI() {
    var z = document.getElementById('zoom');
    if (sheet.classList.contains('open') || (z && z.classList.contains('on'))) return;
    stage.classList.add('ui-hidden');
  }
  function showUI() {
    stage.classList.remove('ui-hidden');
    clearTimeout(uiTimer);
    uiTimer = setTimeout(hideUI, 2000);
  }
  window.showUI = showUI;
  showUI();
  stage.addEventListener('pointerup', function (e) {
    if (flip && flip.dragged) return;
    if (e.target.closest && e.target.closest('#bar,#sheet,#zoom')) return;
    if (stage.classList.contains('ui-hidden')) showUI();
  }, true);
  stage.addEventListener('pointermove', function () {
    if (stage.classList.contains('ui-hidden')) return;
    clearTimeout(uiTimer); uiTimer = setTimeout(hideUI, 2000);
  }, true);

  var rz;
  window.addEventListener('resize', function () {
    clearTimeout(rz);
    rz = setTimeout(function () {
      var keep = page;
      build();
      page = keep; updateChrome();
    }, 180);
  });

  build();
  soundBtn();
  updateChrome();
  showUI();
  setTimeout(hideBoot, 3500);

  /* ---------- search ---------- */

  var searchData = null, searchReq = null;

  function norm(s) {
    return (s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه')
      .toLowerCase();
  }

  function loadSearch() {
    if (searchData) return Promise.resolve(searchData);
    if (searchReq) return searchReq;
    searchReq = fetch('assets/search.json' + (window.__V ? '?v=' + window.__V : '')).then(function (r) { return r.json(); })
      .then(function (j) { searchData = j; return j; })
      .catch(function () { searchData = { pages: [] }; return searchData; });
    return searchReq;
  }

  function searchPanel() {
    var h = '<div id="searchBox"><input id="searchInput" type="search" placeholder="Search the menu" autocomplete="off"><button id="searchGo">Search</button></div><div id="results"><div class="none">Type a word, like شاورما or جريلد.</div></div>';
    openSheet('SEARCH', h, function () {
      var input = document.getElementById('searchInput');
      var out = document.getElementById('results');
      input.focus();
      var t;
      function run() {
        var q = norm(input.value.trim());
        if (q.length < 2) { out.innerHTML = '<div class="none">Type at least two letters.</div>'; return; }
        out.innerHTML = '<div class="none">Searching...</div>';
        loadSearch().then(function (d) {
          var hits = [];
          (d.pages || []).forEach(function (p) {
            var t2 = norm(p.t);
            var i = t2.indexOf(q);
            if (i !== -1) {
              var raw = p.t;
              var from = Math.max(0, i - 30);
              hits.push({ n: p.n - 1, s: raw.slice(from, from + 90) });
            }
          });
          if (!hits.length) { out.innerHTML = '<div class="none">Nothing found. Try another spelling or a shorter word.</div>'; return; }
          out.innerHTML = hits.slice(0, 40).map(function (h2) {
            return '<div class="r" data-i="' + h2.n + '"><b>Page ' + (h2.n + 1) + '</b><small>' + escapeHtml(h2.s) + '</small></div>';
          }).join('');
        });
      }
      function escapeHtml(s) { return s.replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
      input.addEventListener('input', function () { clearTimeout(t); t = setTimeout(run, 220); });
      document.getElementById('searchGo').addEventListener('click', run);
      out.addEventListener('click', function (e) {
        var r = e.target.closest('[data-i]');
        if (r) { go(+r.dataset.i); closeSheet(); }
      });
    });
  }

  /* ---------- zoom ---------- */

  var zoom = document.getElementById('zoom');
  var zoomImg = document.getElementById('zoomImg');
  var zs = { s: 1, x: 0, y: 0, fit: 1 };

  function closeZoom() { zoom.classList.remove('on'); zoomImg.removeAttribute('src'); }
  document.getElementById('zoomClose').addEventListener('click', closeZoom);

  function openZoom(idx) {
    zoomImg.onload = function () {
      var vw = window.innerWidth, vh = window.innerHeight;
      var iw = zoomImg.naturalWidth, ih = zoomImg.naturalHeight;
      zs.fit = Math.min(vw / iw, vh / ih);
      zs.s = zs.fit;
      zs.x = (vw - iw * zs.fit) / 2;
      zs.y = (vh - ih * zs.fit) / 2;
      applyZoom();
    };
    zoomImg.src = src(idx);
    zoom.classList.add('on');
  }
  function applyZoom() {
    zoomImg.style.transform = 'translate(' + zs.x + 'px,' + zs.y + 'px) scale(' + zs.s + ')';
  }
  (function zoomGestures() {
    var pts = {}, start = null, lastTap = 0;
    zoom.addEventListener('pointerdown', function (e) {
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      zoom.setPointerCapture(e.pointerId);
      var ids = Object.keys(pts);
      if (ids.length === 1) {
        var now = Date.now();
        if (now - lastTap < 300) {
          zs.s = zs.s > zs.fit * 1.4 ? zs.fit : zs.fit * 2.4;
          if (zs.s === zs.fit) { zs.x = (window.innerWidth - zoomImg.naturalWidth * zs.fit) / 2; zs.y = (window.innerHeight - zoomImg.naturalHeight * zs.fit) / 2; }
          applyZoom();
        }
        lastTap = now;
        start = { x: e.clientX, y: e.clientY, zx: zs.x, zy: zs.y, d: 0 };
      } else if (ids.length === 2) {
        var a = pts[ids[0]], b = pts[ids[1]];
        start = { d: Math.hypot(a.x - b.x, a.y - b.y), s: zs.s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, zx: zs.x, zy: zs.y };
      }
    });
    zoom.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length === 2 && start && start.d) {
        var a = pts[ids[0]], b = pts[ids[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y);
        var cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        var ns = Math.max(zs.fit * 0.9, Math.min(zs.fit * 6, start.s * (d / start.d)));
        var k = ns / start.s;
        zs.x = cx - k * (start.cx - start.zx);
        zs.y = cy - k * (start.cy - start.zy);
        zs.s = ns;
        applyZoom();
      } else if (ids.length === 1 && start && start.zx !== undefined) {
        zs.x = start.zx + (e.clientX - start.x);
        zs.y = start.zy + (e.clientY - start.y);
        applyZoom();
      }
    });
    function up(e) {
      delete pts[e.pointerId];
      if (!Object.keys(pts).length) start = null;
    }
    zoom.addEventListener('pointerup', up);
    zoom.addEventListener('pointercancel', up);
  })();

  /* ---------- print ---------- */

  function doPrint() {
    var area = document.getElementById('printArea');
    if (!area.childNodes.length) {
      var h = '';
      for (var i = 0; i < COUNT; i++) h += '<img src="' + src(i) + '" alt="">';
      area.innerHTML = h;
    }
    var imgs = area.querySelectorAll('img');
    var left = imgs.length;
    Array.prototype.forEach.call(imgs, function (im) {
      if (im.complete) { if (--left === 0) window.print(); }
      else im.addEventListener('load', function () { if (--left === 0) window.print(); });
      im.addEventListener('error', function () { if (--left === 0) window.print(); });
    });
    setTimeout(function () { window.print(); }, 4000);
  }

  /* ---------- fullscreen ---------- */

  function toggleFull() {
    var d = document;
    if (!d.fullscreenElement && !d.webkitFullscreenElement) {
      var el = stage;
      if (el.requestFullscreen) el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } else {
      if (d.exitFullscreen) d.exitFullscreen();
      else if (d.webkitExitFullscreen) d.webkitExitFullscreen();
    }
  }

  /* ---------- share ---------- */

  function doShare() {
    var url = location.href.split('#')[0];
    if (navigator.share) {
      navigator.share({ title: document.title, url: url }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('Link copied'); },
        function () { toast(url); });
    } else {
      toast(url);
    }
  }

  /* ---------- flip sound ---------- */

  var actx = null, noiseBuf = null;

  function playFlip() {
    if (!prefs.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      if (!noiseBuf) {
        var len = Math.floor(actx.sampleRate * 0.32);
        noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
      var s = actx.createBufferSource();
      s.buffer = noiseBuf;
      var bp = actx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2600, actx.currentTime);
      bp.frequency.exponentialRampToValueAtTime(900, actx.currentTime + 0.28);
      bp.Q.value = 0.9;
      var g = actx.createGain();
      g.gain.setValueAtTime(0.0001, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.16, actx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.3);
      s.connect(bp); bp.connect(g); g.connect(actx.destination);
      s.onended = function () {
        try { if (actx && actx.state === 'running') actx.suspend(); } catch (e) {}
      };
      s.start();
    } catch (e) {}
  }

  window.addEventListener('load', function () {
    if (!host.querySelector('.stf__block')) build();
  });

  /* swipe fallback: guarantee a turn on phones even if the engine's own drag misses */
  var swX = null, swY = null, swT = 0, swPage = 0, lastDx = 0, lastDxT = 0, flipSeq = 0, swFlip = 0;
  stage.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('#bar,#sheet,#zoom,.nav')) { swX = null; return; }
    swX = e.clientX; swY = e.clientY; swT = Date.now(); swPage = page; swFlip = flipSeq;
  }, true);
  stage.addEventListener('pointerup', function (e) {
    if (swX === null) return;
    var dx = e.clientX - swX, dy = e.clientY - swY, dt = Date.now() - swT;
    swX = null;
    if (page !== swPage) return;
    lastDx = dx; lastDxT = Date.now();
    var clear = Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 900;
    if (!clear) return;
    /* wait for the engine's own release handling, then turn only if it did nothing */
    /* the canvas renderer follows the finger itself; nothing to do here */
  }, true);

  /* ---- long press a page to share it ---- */
  var lpTimer = null, lpStart = null;
  function pageFile(n) {
    var src = 'pages/' + String(n + 1).padStart(2, '0') + '.webp' + (window.__V ? '?v=' + window.__V : '');
    return fetch(src).then(function (r) { return r.blob(); }).then(function (b) {
      return createImageBitmap(b);
    }).then(function (bmp) {
      var c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      var x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(bmp, 0, 0);
      return new Promise(function (res) {
        c.toBlob(function (out) {
          res(new File([out], 'potela-zone-page-' + (n + 1) + '.jpg', { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.92);
      });
    });
  }
  function sharePage(n) {
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
    pageFile(n).then(function (file) {
      var data = { files: [file], title: 'POTELA ZONE', text: 'صفحة ' + (n + 1) + ' من منيو بوتيلا زون' };
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        navigator.share(data).catch(function () { });
        return;
      }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      toast('الصفحة اتحملت');
    }).catch(function () { toast('مش قادر أحمل الصفحة'); });
  }
  function bindLongPress() {
    stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest && e.target.closest('#bar,#sheet,#zoom,.nav,#railPill,#bottomBar')) return;
      if (e.button && e.button !== 0) return;
      lpStart = { x: e.clientX, y: e.clientY };
      clearTimeout(lpTimer);
      lpTimer = setTimeout(function () {
        if (!lpStart) return;
        var n = page;
        lpStart = null;
        /* a long press must not also land as a tap on the dish under the finger */
        var eat = function (ev) {
          ev.stopPropagation(); ev.preventDefault();
          window.removeEventListener('click', eat, true);
        };
        window.addEventListener('click', eat, true);
        setTimeout(function () { window.removeEventListener('click', eat, true); }, 800);
        sharePage(n);
      }, 480);
    }, true);
    stage.addEventListener('pointermove', function (e) {
      if (!lpStart) return;
      if (Math.abs(e.clientX - lpStart.x) > 8 || Math.abs(e.clientY - lpStart.y) > 8) {
        lpStart = null; clearTimeout(lpTimer);
      }
    }, true);
    function cancel() { lpStart = null; clearTimeout(lpTimer); }
    stage.addEventListener('pointerup', cancel, true);
    stage.addEventListener('pointercancel', cancel, true);
    stage.addEventListener('contextmenu', function (e) {
      if (e.target.closest && e.target.closest('#bar,#sheet,#zoom,.nav,.hotb,#bottomBar')) return;
      e.preventDefault();
    });
  }

  loadHotspots();

})();