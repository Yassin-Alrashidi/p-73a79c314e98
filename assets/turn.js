/* Potela turn: a real paper curl.
   The sheet does not hinge on the spine. It peels from the free edge and rolls
   up into a cylinder that travels across the page, exactly like the reference
   viewer: the fold line starts at the edge you drag from and sweeps to the
   spine while the roll grows. The sheet is cut into vertical slices, each one
   placed on the arc of that cylinder with a CSS 3D transform, so the surface
   bends instead of rotating as one plane. Front faces carry the page, back
   faces are the blank paper back, and a shadow falls on the page underneath.

   Only transform / opacity / background-position change per frame.
   API matches the subset of StPageFlip that app.js uses. */
(function () {
  'use strict';
  var N = 16;                     /* slices across the sheet */
  /* edge shadow + crest highlight in one gradient, scaled per frame by opacity */
  var TONE = 'linear-gradient(180deg, rgba(20,26,20,0.55) 0%, rgba(20,26,20,0.09) 15%, rgba(255,253,247,0.92) 33%, rgba(255,253,247,0.92) 62%, rgba(20,26,20,0.09) 85%, rgba(20,26,20,0.55) 100%)';
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function el(cls, css) {
    var d = document.createElement('div');
    d.className = cls;
    if (css) d.style.cssText = css;
    return d;
  }

  function Turn(host, opts) {
    opts = opts || {};
    this.host = host;
    this.pw = Math.round(opts.width);
    this.ph = Math.round(opts.height);
    this.spread = !opts.usePortrait && this.pw * 2 <= window.innerWidth;
    this.page = opts.startPage || 0;
    this.flippingTime = opts.flippingTime || 520;
    this.items = []; this.imgs = [];
    this.h = {};
    this.anim = null;
    this.dragged = false;
    this.buildDom();
    this.layout();
    this.bindPointer();
  }

  Turn.prototype.buildDom = function () {
    var host = this.host, self = this;
    host.innerHTML = '';
    this.stage = el('tf-stage', 'position:absolute;left:0;top:0;perspective:1800px;perspective-origin:50% 45%;');
    this.under = el('tf-under', 'position:absolute;left:0;top:0;');
    this.underImgs = [document.createElement('img'), document.createElement('img')];
    this.underImgs.forEach(function (im) { im.style.cssText = 'position:absolute;top:0;display:block;object-fit:fill;'; });
    this.under.appendChild(this.underImgs[0]);
    this.under.appendChild(this.underImgs[1]);

    this.shade = el('tf-shade', 'position:absolute;top:0;opacity:0;pointer-events:none;will-change:opacity,left,width;');

    this.curl = el('tf-curl', 'position:absolute;top:0;transform-style:preserve-3d;');
    this.slices = [];

    this.foldR = el('tf-fold', 'position:absolute;top:0;opacity:0;pointer-events:none;will-change:opacity,left;');
    this.foldL = el('tf-fold', 'position:absolute;top:0;opacity:0;pointer-events:none;will-change:opacity,left;');
    this.stage.appendChild(this.under);
    this.stage.appendChild(this.shade);
    this.stage.appendChild(this.foldL);
    this.stage.appendChild(this.foldR);
    this.stage.appendChild(this.curl);
    host.appendChild(this.stage);
    this.curl.style.display = 'none';
    void self;
  };

  Turn.prototype.layout = function () {
    var w = this.spread ? this.pw * 2 : this.pw, h = this.ph;
    this.host.style.width = w + 'px';
    this.host.style.height = h + 'px';
    this.host.style.position = 'relative';
    this.stage.style.width = w + 'px';
    this.stage.style.height = h + 'px';
    this.under.style.width = w + 'px';
    this.under.style.height = h + 'px';
    this.underImgs[0].style.width = this.pw + 'px'; this.underImgs[0].style.height = h + 'px';
    this.underImgs[1].style.width = this.pw + 'px'; this.underImgs[1].style.height = h + 'px';
    this.underImgs[1].style.left = this.pw + 'px';
    this.shade.style.height = h + 'px';
    this.shade.style.left = '0px';
    this.shade.style.background = 'linear-gradient(90deg, rgba(20,26,20,0) 0%, rgba(20,26,20,0) 40%, rgba(20,26,20,0.16) 62%, rgba(20,26,20,0.04) 78%, rgba(20,26,20,0) 100%)';
    this.foldL.style.height = h + 'px';
    this.foldR.style.height = h + 'px';
    this.foldL.style.width = '56px';
    this.foldL.style.left = '0px';
    this.foldR.style.width = '64px';
    this.foldR.style.left = '0px';
    this.foldL.style.background = 'linear-gradient(90deg, rgba(20,26,20,0) 0%, rgba(20,26,20,0.16) 100%)';
    this.foldR.style.background = 'linear-gradient(90deg, rgba(20,26,20,0.18) 0%, rgba(20,26,20,0) 100%)';
    this.curl.style.width = this.pw + 'px';
    this.curl.style.height = h + 'px';

    /* integer slice widths + 1px overlap so strips tile with no hairline seams */
    var sw = Math.max(6, Math.round(this.pw / N));
    var n = Math.ceil(this.pw / sw);
    this.curl.innerHTML = '';
    this.slices = [];
    for (var i = 0; i < n; i++) {
      var box = el('tf-slice', 'position:absolute;left:0;top:0;transform-style:preserve-3d;will-change:transform;transform-origin:0 50%;');
      var f = el('tf-face tf-front', 'position:absolute;left:0;top:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;background-repeat:no-repeat;');
      var b = el('tf-face tf-back', 'position:absolute;left:0;top:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;transform:rotateY(180deg);background:linear-gradient(100deg,#fbf7ee,#efe9dc);');
      /* one tone layer per face: edge shadow and crest highlight are baked into
         a single gradient, so a slice costs two layers instead of four */
      var tone = el('tf-tone', 'position:absolute;left:0;top:0;opacity:0;pointer-events:none;will-change:opacity;background:' + TONE + ';');
      var bw = (i === n - 1 ? this.pw - i * sw : sw + 1) + 'px';
      tone.style.width = bw; tone.style.height = h + 'px';
      var tone2 = tone.cloneNode(false);
      tone2.style.width = bw; tone2.style.height = h + 'px';
      box.style.width = bw; box.style.height = h + 'px';
      f.style.width = bw; f.style.height = h + 'px';
      b.style.width = bw; b.style.height = h + 'px';
      f.appendChild(tone);
      b.appendChild(tone2);
      box.appendChild(f); box.appendChild(b);
      this.curl.appendChild(box);
      this.slices.push({ box: box, front: f, back: b, tone: tone, tone2: tone2 });
    }
    this.N = n;
    this.sliceW = sw;
    this.W = w;
    this._bg = null;
    this.render();
  };

  Turn.prototype.on = function (ev, cb) { (this.h[ev] = this.h[ev] || []).push(cb); };
  Turn.prototype.emit = function (ev, data) { (this.h[ev] || []).forEach(function (cb) { try { cb({ data: data }); } catch (e) {} }); };

  Turn.prototype.loadFromHTML = function (items) {
    items.forEach(function (d) { d.style.display = 'none'; });
    this.items = items;
    this.imgs = items.map(function (d) { return d.querySelector('img'); });
    this.page = clamp(this.page, 0, items.length - 1);
    this.emit('init', { page: this.page });
    this.render();
  };

  /* Pay for first-use costs while the reader is still on the cover: the first
     gesture must not also create layers or upload textures. Runs a hidden
     forward sweep at 1% opacity and leaves the sheet layer warm and flat. */
  Turn.prototype.prewarm = function () {
    var self = this;
    if (!this.items.length) return;
    var steps = [0.1, 0.35, 0.62, 0.9, 0.99], i = 0;
    this.curl.style.opacity = '0.01';
    this.under.style.opacity = '0.01';
    var next = function () {
      if (i < steps.length) {
        try { self.pose(1, steps[i]); } catch (e) { }
        i++;
        requestAnimationFrame(next);
        return;
      }
      try { self.pose(1, 0); } catch (e) { }
      self.curl.style.opacity = '0.01';
      self.under.style.opacity = '1';
      var cur = self.visible(self.page);
      self.underImgs[0].src = self.srcOf(cur[0]);
      self.underImgs[0].style.left = '0px';
      self.underImgs[0].style.display = 'block';
      self.underImgs[1].style.display = 'none';
    };
    requestAnimationFrame(next);
  };

  Turn.prototype.getCurrentPageIndex = function () { return this.page; };
  Turn.prototype.destroy = function () { this.host.innerHTML = ''; };

  Turn.prototype.visible = function (p) {
    if (!this.spread) return [p];
    if (p === 0) return [null, 0];
    return [p, Math.min(p + 1, this.items.length - 1)];
  };

  Turn.prototype.step = function (dir) {
    var last = this.items.length - 1;
    if (!this.spread) return dir > 0 ? Math.min(this.page + 1, last) : Math.max(this.page - 1, 0);
    if (dir > 0) return this.page === 0 ? Math.min(1, last) : Math.min(this.page + 2, last);
    return this.page <= 1 ? 0 : this.page - 2;
  };

  Turn.prototype.srcOf = function (i) {
    if (i === null || i === undefined || i < 0 || i >= this.imgs.length) return '';
    var im = this.imgs[i];
    return im ? im.src : '';
  };

  /* static view: the page (or spread) you are on */
  Turn.prototype.render = function () {
    var v = this.visible(this.page);
    this.curl.style.display = 'none';
    this.shade.style.opacity = 0;
    this.foldL.style.opacity = 0;
    this.foldR.style.opacity = 0;
    if (this.backPanel) this.backPanel.style.display = 'none';
    if (this.creaseWrap) this.creaseWrap.style.display = 'none';
    var s0 = this.srcOf(v[0]), s1 = this.spread ? this.srcOf(v[1]) : '';
    this.underImgs[0].src = s0 || '';
    this.underImgs[0].style.left = '0px';
    this.underImgs[0].style.display = s0 ? 'block' : 'none';
    this.underImgs[1].src = s1 || '';
    this.underImgs[1].style.left = this.pw + 'px';
    this.underImgs[1].style.display = s1 ? 'block' : 'none';
  };

  /* set up which pages take part, then pose the curl at progress t (0..1) */
  Turn.prototype.pose = function (dir, t) {
    var pw = this.pw, h = this.ph, W = this.W, self = this;
    t = clamp(t, 0, 1);
    var sheetSrc, sheetLeft = 0;
    if (dir > 0) {
      var cur = this.visible(this.page), nxt = this.visible(this.step(1));
      if (!this.spread) {
        this.underImgs[0].src = this.srcOf(nxt[0]);
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].style.display = 'none';
        sheetSrc = this.srcOf(cur[0]);
        sheetLeft = 0;
      } else {
        this.underImgs[0].src = this.srcOf(cur[0]);
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].src = this.srcOf(nxt[1]);
        this.underImgs[1].style.left = pw + 'px';
        this.underImgs[1].style.display = 'block';
        sheetSrc = this.srcOf(cur[1]);
        sheetLeft = pw;
      }
    } else {
      var prv = this.visible(this.step(-1)), cur2 = this.visible(this.page);
      if (!this.spread) {
        this.underImgs[0].src = this.srcOf(cur2[0]);
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].style.display = 'none';
        sheetSrc = this.srcOf(prv[0]);
        sheetLeft = 0;
      } else {
        this.underImgs[0].src = this.srcOf(cur2[0]);
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].src = this.srcOf(cur2[1]);
        this.underImgs[1].style.left = pw + 'px';
        this.underImgs[1].style.display = 'block';
        sheetSrc = this.srcOf(prv[1]);
        sheetLeft = pw;
      }
    }

    this.curl.style.display = 'block';
    this.curl.style.left = sheetLeft + 'px';

    /* the page image painted across the slices, one strip each */
    var bg = sheetSrc ? 'url("' + sheetSrc + '")' : 'none';
    var sw = this.sliceW;
    if (this._bg !== sheetSrc) {
      this._bg = sheetSrc;
      this.slices.forEach(function (s, i) {
        s.front.style.backgroundImage = bg;
        s.front.style.backgroundSize = pw + 'px ' + h + 'px';
        s.front.style.backgroundPosition = (-i * sw) + 'px 0px';
      });
    }

    /* the sheet is anchored at the spine and peels from its free edge: the
       lifted part bends over as a broad shallow curve, the fold line travels
       left, and the next page is uncovered behind it */
    var R = Math.max(42, pw * 0.36) * (1 + 0.12 * t);
    var f = pw * (1 - t);
    var stepA = sw / R;
    var chord = 1;
    var maxX = 0;
    for (var i = 0; i < this.N; i++) {
      var sl = this.slices[i], x0 = i * sw, d = x0 - f, tf, phi = 0;
      if (d <= 0) {
        tf = 'translate3d(' + x0.toFixed(2) + 'px,0,0)';
      } else {
        phi = d / R;
        var X = f + R * Math.sin(phi);
        var Z = R * (1 - Math.cos(phi));
        tf = 'translate3d(' + X.toFixed(2) + 'px,0,' + Z.toFixed(2) + 'px) rotateY(' + (-phi * 180 / Math.PI).toFixed(2) + 'deg)';
        if (X > maxX) maxX = X;
      }
      sl.box.style.transform = tf;
      var dark = phi > 0 ? clamp(0.95 * (1 - Math.cos(phi)) * 0.5, 0.03, 0.72) : 0;
      var crest = phi > 0 ? Math.max(0, 1 - Math.abs(phi - 1.9) / 1.0) : 0;
      var tone = Math.min(0.86, dark + 0.22 * 0.6 * crest);
      if (Math.abs((sl._d || -1) - tone) > 0.012) {
        sl._d = tone;
        sl.tone.style.opacity = tone.toFixed(3);
        sl.tone2.style.opacity = tone.toFixed(3);
      }
    }
    this._edgeX = maxX;
    /* a corner drag tilts the fold line away from vertical */
    var tilt = (this.tilt || 0) * Math.sin(Math.PI * t);
    this.curl.style.transformOrigin = '0% 50%';
    this.curl.style.transform = tilt ? 'rotate(' + (tilt * 180 / Math.PI).toFixed(2) + 'deg)' : 'none';

    /* shadow the roll drops on the page underneath */
    var mid = Math.sin(Math.PI * clamp(t, 0, 1));
    this.shade.style.width = this.pw + 'px';
    this.shade.style.transform = 'translateX(' + (sheetLeft + f - this.pw * 0.35).toFixed(1) + 'px)';
    this.shade.style.opacity = (0.26 * mid).toFixed(3);
    /* shadow the lifted sheet drops on the page underneath, and the contact line at the spine side */
    this.foldR.style.transform = 'translateX(' + (sheetLeft + Math.max(0, this._edgeX) - 10).toFixed(1) + 'px)';
    this.foldR.style.opacity = (0.34 * Math.min(1, t * 3)).toFixed(3);
    this.foldL.style.transform = 'translateX(' + (sheetLeft + Math.max(0, this._edgeX) - 56).toFixed(1) + 'px)';
    this.foldL.style.opacity = (0.26 * Math.min(1, t * 3)).toFixed(3);
    void W; void self;
  };

  Turn.prototype.animate = function (dir, fromT, done, noStep) {
    var self = this, t0 = null, dur = this.flippingTime, start = clamp(fromT, 0, 1);
    if (this.anim) this.anim.cancelled = true;
    /* the prewarm leaves the sheet at 1% while it is idle */
    this.curl.style.opacity = '1';
    this.under.style.opacity = '1';
    var a = { dir: dir, t: start, cancelled: false };
    this.anim = a;
    function step(ts) {
      if (a.cancelled) return;
      if (t0 === null) t0 = ts;
      var k = clamp((ts - t0) / dur, 0, 1), e = ease(k);
      a.t = noStep ? start * (1 - e) : start + (1 - start) * e;
      self.pose(dir, a.t);
      if (k < 1) requestAnimationFrame(step);
      else {
        self.anim = null;
        if (!noStep) self.page = self.step(dir);
        self._bg = null;
        self.render();
        self.emit('flip', self.page);
        if (done) done();
      }
    }
    requestAnimationFrame(step);
  };

  Turn.prototype.flipNext = function () {
    if (this.anim || this.step(1) === this.page) return;
    this.animate(1, 0);
  };
  Turn.prototype.flipPrev = function () {
    if (this.anim || this.step(-1) === this.page) return;
    this.animate(-1, 1);
  };
  Turn.prototype.turnToPage = function (n) {
    if (this.anim) { this.anim.cancelled = true; this.anim = null; }
    this.page = clamp(n, 0, this.items.length - 1);
    this._bg = null;
    this.render();
    this.emit('flip', this.page);
  };

  /* event time, so a slow handler or a busy frame cannot fake a slow finger */
  function ets(e) { return (e && e.timeStamp) ? e.timeStamp : Date.now(); }

  /* the crease is the line the grabbed point mirrors across to reach the
     finger: it passes halfway between them, square to the line between them.
     So it starts under the finger, follows it, and turns with the angle the
     finger travels in, from wherever on the page the drag began. Returns the
     turn's progress, 0 at the grab and 1 once the crease has passed the book. */
  Turn.prototype.foldAt = function (s, cx, cy) {
    var fx = cx - s.rectL, fy = cy - s.rectT;
    var dx = fx - s.gx, dy = fy - s.gy;
    var len = Math.sqrt(dx * dx + dy * dy);
    var t = 0;
    if (len >= 0.5) {
      /* the crease's direction is fixed (it always crosses the page from edge
         to edge); the drag only slides it. one page-width of horizontal drag
         turns the page, so the paper that has turned grows with the finger. */
      var nx = -dx / len, ny = -dy / len;
      /* measured off the reference's own frames: its crease is never square
         to the finger's travel, it leans about 4 degrees (dx/dy -0.065, the
         top end ~26px right of the bottom over 405px of page). tilt the
         crease normal by that much so a straight swipe still folds the way
         the reference folds. */
      var th = dx < 0 ? 0.065 : -0.065;
      var ct = Math.cos(th), st = Math.sin(th);
      var nx2 = nx * ct - ny * st, ny2 = nx * st + ny * ct;
      nx = nx2; ny = ny2;
      var cs0 = s.gx * nx + s.gy * ny;
      var w = this.pw;
      /* the crease is the perpendicular bisector of the grab and the finger:
         it starts on the grabbed edge, follows the finger, and the paper that
         has turned is exactly as wide as the drag */
      var cs = cs0 - len / 2;
      t = clamp(Math.abs(dx) / Math.max(1, w), 0, 1);
      if (this.setFold) this.setFold(nx, ny, cs, cs);
    }
    return t;
  };

  Turn.prototype.bindPointer = function () {
    var self = this, start = null;
    document.addEventListener('pointerdown', function (e) {
      if (e.target.closest && e.target.closest('#bar,#sheet,#zoom')) return;
      if (self.anim) { self.anim.cancelled = true; self.anim = null; }
      var r = self.host.getBoundingClientRect();
      var rel = ((e.clientY - r.top) / Math.max(1, r.height)) - 0.5;
      self.tilt = clamp(rel * 0.42, -0.19, 0.19) * (self.spread ? -1 : 1);
      start = { x: e.clientX, y: e.clientY, t: ets(e), dir: 0, moved: false, hist: [], vt: ets(e), v: 0,
        rectL: r.left, rectT: r.top, gx: e.clientX - r.left, gy: e.clientY - r.top };
    });
    document.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) { start = null; return; }
      if (Math.abs(dx) < 3) return;
      start.moved = true;
      self.dragged = true;
      /* finger speed, px per ms, measured over the last ~100ms of real movement */
      var now = ets(e);
      start.hist.push({ t: now, x: e.clientX });
      if (start.hist.length > 16) start.hist.shift();
      start.vt = now;
      clearTimeout(self._dt); self._dt = setTimeout(function () { self.dragged = false; }, 420);
      var dir = dx < 0 ? 1 : -1;
      if (self.step(dir) === self.page) { start.dir = 0; return; }
      start.dir = dir;
      var t = self.foldAt(start, e.clientX, e.clientY);
      self.pose(dir, t);
    });
    function up(e) {
      if (!start) return;
      var s = start; start = null;
      var dx = (e.clientX || 0) - s.x, dt = ets(e) - s.t;
      if (!s.moved || !s.dir) { self.render(); return; }
      var t = self.foldAt(s, e.clientX || s.x, e.clientY || s.y);
      /* speed over the last 100ms of the drag; a finger that rested before
         lifting carries none */
      var speed = 0;
      if (ets(e) - s.vt <= 100 && s.hist.length > 1) {
        var last = s.hist[s.hist.length - 1], first = s.hist[0];
        for (var i = s.hist.length - 1; i >= 0; i--) {
          first = s.hist[i];
          if (last.t - first.t >= 60) break;
        }
        var span = last.t - first.t;
        if (span > 0) speed = Math.abs(last.x - first.x) / span;
      }
      var fast = (dt < 260 && t > 0.08) || speed > 0.6;
      var hard = speed > 2.0 && t > 0.05;
      var go = t > 0.3 || fast;
      window.__lastRelease = { t: +t.toFixed(3), speed: +speed.toFixed(2), dt: dt, dir: s.dir, go: go, hard: hard, moved: s.moved, samples: s.hist.length };
      var base = self.flippingTime;
      self.flippingTime = base * Math.max(0.35, 1 - t * 0.5);
      var second = hard && self.step(s.dir) !== self.page ? function () {
        self.flippingTime = base;
        if (s.dir > 0) self.flipNext(); else self.flipPrev();
      } : null;
      if (go) self.animate(s.dir, t, second);
      else self.animate(s.dir, t, null, true);
      setTimeout(function () { self.flippingTime = base; }, 900);
    }
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    /* older browsers without pointer events get the touch bridge; where pointer
       events exist the native ones are used as they are, so the finger's own
       timestamps reach the release handler instead of a duplicated event */
    if (!window.PointerEvent) {
      document.addEventListener('touchstart', function (e) {
        var t = e.touches[0]; if (!t) return;
        document.dispatchEvent(new PointerEvent('pointerdown', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
      }, { passive: true });
      document.addEventListener('touchmove', function (e) {
        var t = e.touches[0]; if (!t) return;
        document.dispatchEvent(new PointerEvent('pointermove', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
      }, { passive: true });
      document.addEventListener('touchend', function (e) {
        var t = e.changedTouches[0]; if (!t) return;
        document.dispatchEvent(new PointerEvent('pointerup', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
      }, { passive: true });
    }
  };

  window.St = window.St || {};
  window.St.PageFlip = Turn;
})();
