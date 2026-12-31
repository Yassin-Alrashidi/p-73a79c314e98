/* Potela turn: canvas page-curl renderer. API matches the subset of StPageFlip
   that app.js uses (loadFromHTML / flipNext / flipPrev / turnToPage /
   getCurrentPageIndex / on / destroy).
   The sheet's back face always shows the next page upright: only the geometry
   moves, never the content. */
(function () {
  'use strict';
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  var STRIPS = 26;

  function Turn(host, opts) {
    opts = opts || {};
    this.host = host;
    this.pw = Math.round(opts.width);
    this.ph = Math.round(opts.height);
    this.spread = !opts.usePortrait && this.pw * 2 <= window.innerWidth;
    this.page = opts.startPage || 0;
    this.flippingTime = opts.flippingTime || 650;
    this.items = []; this.imgs = [];
    this.h = {};
    this.anim = null;
    this.drag = null;
    var cv = document.createElement('canvas');
    cv.className = 'turn-canvas';
    cv.style.cssText = 'display:block;touch-action:pan-y;user-select:none;';
    host.innerHTML = '';
    host.appendChild(cv);
    this.canvas = cv;
    this.ctx = cv.getContext('2d');
    this.layout();
    this.bindPointer();
  }

  Turn.prototype.layout = function () {
    var w = this.spread ? this.pw * 2 : this.pw;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.host.style.width = w + 'px';
    this.host.style.height = this.ph + 'px';
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = this.ph + 'px';
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(this.ph * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = w;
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

  Turn.prototype.img = function (i) {
    if (i === null || i === undefined || i < 0 || i >= this.imgs.length) return null;
    var im = this.imgs[i];
    return (im && im.complete && im.naturalWidth) ? im : null;
  };


  Turn.prototype.drawPage = function (i, x) {
    var c = this.ctx, im = this.img(i);
    if (!im) { c.fillStyle = '#F7F3E8'; c.fillRect(x, 0, this.pw, this.ph); return; }
    c.drawImage(im, x, 0, this.pw, this.ph);
  };

  /* a page clipped to [a,b], drawn upright, with a roll bulge toward the fold */
  Turn.prototype.drawRolled = function (i, x0, a, b, fold, p) {
    var c = this.ctx, h = this.ph, im = this.img(i);
    if (b - a < 1) return;
    c.save();
    c.beginPath(); c.rect(a, 0, b - a, h); c.clip();
    if (!im) { c.fillStyle = '#F7F3E8'; c.fillRect(a, 0, b - a, h); }
    else {
      var n = STRIPS, span = b - a;
      for (var k = 0; k < n; k++) {
        var d0 = a + span * k / n, d1 = a + span * (k + 1) / n, dw = d1 - d0;
        if (dw < 0.5) continue;
        var dist = Math.abs(d0 + dw / 2 - fold) / Math.max(1, span);
        var bulge = Math.sin(Math.PI * clamp(1 - dist, 0, 1)) * 8 * (0.4 + 0.6 * p);
        c.drawImage(im, (d0 - x0) / this.pw * im.naturalWidth, 0, dw / this.pw * im.naturalWidth, im.naturalHeight,
          d0, -bulge, dw, h + bulge * 2);
      }
    }
    c.restore();
  };

  Turn.prototype.shade = function (a, b, from, to, alpha) {
    var c = this.ctx;
    if (b - a < 1) return;
    var g = c.createLinearGradient(from, 0, to, 0);
    g.addColorStop(0, 'rgba(0,0,0,' + alpha + ')');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(a, 0, b - a, this.ph);
  };

  /* ---------- single page turn ---------- */
  Turn.prototype.turnSingle = function (front, back, p) {
    var W = this.pw, H = this.ph, c = this.ctx;
    var fx = W * (1 - p);
    var amp = 12 * (0.35 + 0.65 * p) + 4;
    /* the incoming sheet first: its leading edge is a curve, not a straight line */
    if (fx < W - 0.5) {
      c.save();
      c.beginPath();
      c.moveTo(Math.min(W, fx + amp), 0);
      c.quadraticCurveTo(Math.max(0, fx - amp * 1.5), H / 2, Math.min(W, fx + amp), H);
      c.lineTo(W, H); c.lineTo(W, 0); c.closePath();
      c.clip();
      this.drawRolled(back, 0, Math.max(0, fx - amp * 1.6), W, fx, p);
      c.restore();
      var g = c.createLinearGradient(Math.max(0, fx - amp * 1.6), 0, Math.min(W, fx + 26), 0);
      g.addColorStop(0, 'rgba(0,0,0,0.16)');
      g.addColorStop(0.55, 'rgba(255,255,255,' + (0.16 * p).toFixed(2) + ')');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.save();
      c.beginPath();
      c.moveTo(Math.min(W, fx + amp), 0);
      c.quadraticCurveTo(Math.max(0, fx - amp * 1.5), H / 2, Math.min(W, fx + amp), H);
      c.lineTo(W, H); c.lineTo(W, 0); c.closePath();
      c.clip();
      c.fillStyle = g; c.fillRect(Math.max(0, fx - amp * 1.6), 0, Math.min(W, fx + 26) - Math.max(0, fx - amp * 1.6), H);
      c.restore();
    }
    /* the sheet still lying flat, right up to the curved edge */
    var flat = Math.max(0, fx - amp * 0.75);
    if (flat > 0.5) {
      c.save(); c.beginPath(); c.rect(0, 0, flat, H); c.clip();
      this.drawPage(front, 0);
      c.restore();
      this.shade(Math.max(0, flat - 70), flat, flat - 70, flat, 0.26 * (0.4 + 0.6 * p));
    }
  };

  /* ---------- spread turn: only the right page moves ---------- */
  Turn.prototype.turnSpread = function (cur, nxt, p) {
    var pw = this.pw, W = this.W, c = this.ctx;
    var fx = 2 * pw - pw * p;          /* fold travels from the right edge to the spine */
    /* left half: still the current left page until the sheet's back covers it */
    this.drawPage(cur[0], 0);
    /* right half: the page revealed underneath */
    c.save(); c.beginPath(); c.rect(pw, 0, Math.max(0, fx - pw), this.ph); c.clip();
    this.drawPage(nxt[1], pw);
    c.restore();
    /* the sheet still lying flat on the right */
    if (fx < W - 0.5) {
      c.save(); c.beginPath(); c.rect(fx, 0, W - fx, this.ph); c.clip();
      this.drawPage(cur[1], pw);
      c.restore();
      this.shade(Math.max(pw, fx - 70), fx, fx - 70, fx, 0.22 * p);
    }
    /* the back of the sheet landing on the left half */
    var cover = 2 * pw - fx;           /* how much of the left half is covered */
    if (cover > 0.5) {
      this.drawRolled(nxt[0], 0, pw - cover, pw, pw - cover, p);
      this.shade(Math.max(0, pw - cover), Math.min(pw, pw - cover + 18), pw - cover + 18, pw - cover, 0.28);
    }
  };

  Turn.prototype.render = function () {
    var c = this.ctx, W = this.W, H = this.ph;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#F7F3E8'; c.fillRect(0, 0, W, H);
    var a = this.anim;
    if (!a) {
      var v = this.visible(this.page);
      this.drawPage(v[0], 0);
      if (this.spread) this.drawPage(v[1], this.pw);
      return;
    }
    var p = a.p;
    if (!this.spread) {
      if (a.dir > 0) this.turnSingle(this.page, this.page + 1, p);
      else this.turnSingle(this.page - 1, this.page, 1 - p);
    } else {
      var cur = this.visible(this.page);
      if (a.dir > 0) this.turnSpread(cur, this.visible(this.step(1)), p);
      else this.turnSpread(this.visible(this.step(-1)), cur, 1 - p);
    }
  };

  Turn.prototype.animate = function (dir, done) {
    var self = this, t0 = null, dur = this.flippingTime;
    var startP = this.anim ? this.anim.p : (dir > 0 ? 0 : 1);
    if (this.anim) { this.anim.cancelled = true; }
    var a = { dir: dir, p: startP, cancelled: false };
    this.anim = a;
    function step(ts) {
      if (a.cancelled) return;
      if (t0 === null) t0 = ts;
      var k = clamp((ts - t0) / dur, 0, 1);
      var e = ease(k);
      a.p = dir > 0 ? startP + (1 - startP) * e : startP * (1 - e);
      self.render();
      if (k < 1) requestAnimationFrame(step);
      else {
        self.anim = null;
        self.page = self.step(dir);
        self.render();
        self.emit('flip', self.page);
        if (done) done();
      }
    }
    requestAnimationFrame(step);
  };

  Turn.prototype.flipNext = function () {
    if (this.anim || this.page >= this.items.length - 1) return;
    this.animate(1);
  };
  Turn.prototype.flipPrev = function () {
    if (this.anim || this.page <= 0) return;
    this.animate(-1);
  };
  Turn.prototype.turnToPage = function (n) {
    if (this.anim) { this.anim.cancelled = true; this.anim = null; }
    this.page = clamp(n, 0, this.items.length - 1);
    this.render();
    this.emit('flip', this.page);
  };

  /* the page follows the finger */
  Turn.prototype.bindPointer = function () {
    var self = this, cv = this.canvas, start = null;
    cv.addEventListener('pointerdown', function (e) {
      if (self.anim) { self.anim.cancelled = true; self.anim = null; }
      start = { x: e.clientX, y: e.clientY, t: Date.now(), dir: 0, moved: false };
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    });
    cv.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) { start = null; return; }
      if (Math.abs(dx) < 3) return;
      start.moved = true;
      var dir = dx < 0 ? 1 : -1;
      if (self.step(dir) === self.page) { start.dir = 0; return; }
      start.dir = dir;
      var frac = clamp(Math.abs(dx) / self.pw, 0, 1);
      self.anim = { dir: dir, p: dir > 0 ? frac : 1 - frac, drag: true };
      self.render();
    });
    function up(e) {
      if (!start) return;
      var s = start; start = null;
      var dx = (e.clientX || 0) - s.x, dt = Date.now() - s.t;
      if (!s.moved || !s.dir) { if (self.anim && self.anim.drag) { self.anim = null; self.render(); } return; }
      var frac = clamp(Math.abs(dx) / self.pw, 0, 1);
      var fast = dt < 260 && frac > 0.08;
      var go = frac > 0.32 || fast;
      self.anim = null;
      if (go) {
        self.flippingTime = 650 * (1 - frac * 0.55);
        self.anim = { dir: s.dir, p: s.dir > 0 ? frac : 1 - frac, cancelled: false };
        self.animate(s.dir);
        self.flippingTime = 650;
      } else {
        self.anim = { dir: -s.dir, p: s.dir > 0 ? frac : 1 - frac, cancelled: false };
        self.animate(-s.dir);
      }
    }
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('touchstart', function (e) {
      var t = e.touches[0]; if (!t) return;
      cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
    }, { passive: true });
    cv.addEventListener('touchmove', function (e) {
      var t = e.touches[0]; if (!t) return;
      cv.dispatchEvent(new PointerEvent('pointermove', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
    }, { passive: true });
    cv.addEventListener('touchend', function (e) {
      var t = e.changedTouches[0]; if (!t) return;
      cv.dispatchEvent(new PointerEvent('pointerup', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
    }, { passive: true });
  };

  window.St = window.St || {};
  window.St.PageFlip = Turn;
})();
