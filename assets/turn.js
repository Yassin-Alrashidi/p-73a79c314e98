/* Potela turn: canvas page-curl renderer, API-compatible with the subset of
   StPageFlip that app.js uses (loadFromHTML / flipNext / flipPrev / turnToPage /
   getCurrentPageIndex / on / destroy). */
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
    var self = this;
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
    if (p >= this.items.length - 1) return [p - 1, p];
    return [p, p + 1];
  };

  Turn.prototype.drawPage = function (i, x, mirror) {
    if (i === null || i === undefined || i < 0 || i >= this.imgs.length) return;
    var im = this.imgs[i], c = this.ctx, w = this.pw, h = this.ph;
    if (!im || !im.complete || !im.naturalWidth) {
      c.fillStyle = '#fff'; c.fillRect(x, 0, w, h); return;
    }
    c.save();
    if (mirror) { c.translate(x + w, 0); c.scale(-1, 1); c.drawImage(im, 0, 0, w, h); }
    else c.drawImage(im, x, 0, w, h);
    c.restore();
  };

  /* one sheet turning: front page curls away, back page comes over the top */
  Turn.prototype.drawSheet = function (front, back, under, x0, p) {
    var c = this.ctx, w = this.pw, h = this.ph;
    var fold = x0 + w * (1 - p);
    if (under !== null && under !== undefined) this.drawPage(under, x0, false);
    if (fold > x0) {
      c.save(); c.beginPath(); c.rect(x0, 0, fold - x0, h); c.clip();
      this.drawPage(front, x0, false);
      var g = c.createLinearGradient(fold - Math.min(80, (fold - x0) * 0.6), 0, fold, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.22)');
      c.fillStyle = g; c.fillRect(Math.max(x0, fold - 80), 0, Math.min(80, fold - x0), h);
      c.restore();
    }
    var roll = Math.min(w * p, w);
    if (roll <= 1) return;
    var backImg = (back !== null && back !== undefined) ? this.imgs[back] : null;
    var n = STRIPS, i, s0, s1, dx0, dx1, dw, destX, bulge, shade;
    c.save();
    c.beginPath(); c.rect(Math.max(x0, fold - roll), 0, roll, h); c.clip();
    for (i = 0; i < n; i++) {
      s0 = i / n; s1 = (i + 1) / n;
      dx0 = roll * s0; dx1 = roll * s1; dw = dx1 - dx0;
      if (dw < 0.5) continue;
      destX = fold - dx1;
      /* the sheet bulges as it rolls, most at the fold, flattening to the outer edge */
      bulge = Math.sin(Math.PI * clamp(s0 * 1.15, 0, 1)) * 9 * (0.4 + 0.6 * p);
      c.save();
      c.beginPath(); c.rect(destX, 0, dw, h); c.clip();
      if (backImg && backImg.complete && backImg.naturalWidth) {
        c.translate(destX + dw, 0); c.scale(-1, 1);
        c.drawImage(backImg, w - dx1, 0, dw, h, 0, -bulge, dw, h + bulge * 2);
      } else {
        c.fillStyle = '#fff'; c.fillRect(destX, 0, dw, h);
      }
      c.restore();
      shade = 0.04 + 0.20 * Math.sin(Math.PI * clamp(s0, 0, 1)) * (0.5 + 0.5 * p);
      c.fillStyle = 'rgba(22,30,24,' + shade.toFixed(3) + ')';
      c.fillRect(destX, 0, dw, h);
    }
    /* light along the roll, then the shadow the fold casts */
    var gl = c.createLinearGradient(Math.max(x0, fold - roll), 0, fold, 0);
    gl.addColorStop(0, 'rgba(255,255,255,0)');
    gl.addColorStop(0.72, 'rgba(255,255,255,' + (0.10 * p).toFixed(2) + ')');
    gl.addColorStop(1, 'rgba(255,255,255,' + (0.22 * p).toFixed(2) + ')');
    c.fillStyle = gl; c.fillRect(Math.max(x0, fold - roll), 0, roll, h);
    var gd = c.createLinearGradient(fold - Math.min(18, roll), 0, fold, 0);
    gd.addColorStop(0, 'rgba(0,0,0,0)'); gd.addColorStop(1, 'rgba(0,0,0,0.30)');
    c.fillStyle = gd; c.fillRect(fold - Math.min(18, roll), 0, Math.min(18, roll), h);
    c.restore();
  };

  Turn.prototype.drawSpread = function (pair, mirror) {
    this.drawPage(pair[0], 0, mirror);
    this.drawPage(pair[1], this.pw, mirror);
  };

  /* the whole open spread lifts and turns as one sheet */
  Turn.prototype.drawSheetSpread = function (front, back, p) {
    var c = this.ctx, W = this.W, H = this.ph;
    var fold = W * (1 - p);
    if (fold >= W - 0.5) return;
    this.drawSpread(back, false);
    if (fold > 1) {
      c.save(); c.beginPath(); c.rect(fold, 0, W - fold, H); c.clip();
      this.drawSpread(front, false);
      var g = c.createLinearGradient(fold, 0, Math.min(W, fold + 90), 0);
      g.addColorStop(0, 'rgba(0,0,0,0.30)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(fold, 0, Math.min(90, W - fold), H);
      c.restore();
    }
    var span = W * p;
    if (span > 1) {
      c.save(); c.beginPath(); c.rect(0, 0, fold, H); c.clip();
      c.translate(fold, 0); c.scale(-1, 1);
      this.drawSpread(back, false);
      c.restore();
      var g2 = c.createLinearGradient(0, 0, Math.max(1, fold), 0);
      g2.addColorStop(0, 'rgba(0,0,0,0.05)'); g2.addColorStop(1, 'rgba(0,0,0,0.30)');
      c.fillStyle = g2; c.fillRect(0, 0, fold, H);
    }
  };

  Turn.prototype.render = function () {
    var c = this.ctx, W = this.W, H = this.ph;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    var a = this.anim;
    if (!a) {
      var v = this.visible(this.page);
      this.drawPage(v[0], 0, false);
      if (this.spread) this.drawPage(v[1], this.pw, false);
      return;
    }
    var p = a.p;
    if (a.dir > 0) {
      var cur = this.visible(this.page);
      var nxt = this.visible(Math.min(this.page + (this.spread ? 2 : 1), this.items.length - 1));
      if (this.spread) {
        this.drawSpread(nxt, false);
        this.drawSheetSpread(cur, nxt, p);
      } else {
        this.drawSheet(this.page, this.page + 1, this.page + 1, 0, p);
      }
    } else {
      var cur2 = this.visible(this.page);
      var prv = this.visible(Math.max(this.page - (this.spread ? 2 : 1), 0));
      if (this.spread) {
        this.drawSpread(prv, false);
        this.drawSheetSpread(prv, cur2, 1 - p);
      } else {
        /* mirror of the forward turn: the previous page falls back into place */
        var c2 = this.ctx;
        this.drawPage(this.page, 0, false);
        var fold = this.pw * p;
        c2.save(); c2.beginPath(); c2.rect(0, 0, fold, H); c2.clip();
        c2.translate(fold, 0); c2.scale(-1, 1);
        this.drawPage(this.page - 1, 0, false);
        c2.restore();
        var g3 = c2.createLinearGradient(0, 0, fold, 0);
        g3.addColorStop(0, 'rgba(0,0,0,0.30)'); g3.addColorStop(1, 'rgba(0,0,0,0)');
        c2.fillStyle = g3; c2.fillRect(0, 0, fold, H);
      }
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

  Turn.prototype.step = function (dir) {
    var last = this.items.length - 1;
    if (!this.spread) return dir > 0 ? Math.min(this.page + 1, last) : Math.max(this.page - 1, 0);
    if (dir > 0) return this.page === 0 ? Math.min(1, last) : Math.min(this.page + 2, last);
    return this.page <= 1 ? 0 : this.page - 2;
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

  /* finger follows the page */
  Turn.prototype.bindPointer = function () {
    var self = this, cv = this.canvas, start = null;
    cv.addEventListener('pointerdown', function (e) {
      if (self.anim) { self.anim.cancelled = true; self.anim = null; }
      start = { x: e.clientX, y: e.clientY, t: Date.now(), p: 0, dir: 0, moved: false };
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    });
    cv.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) { start = null; return; }
      if (Math.abs(dx) < 3) return;
      start.moved = true;
      var dir = dx < 0 ? 1 : -1;
      if (dir > 0 && self.step(1) === self.page) { start.dir = 0; return; }
      if (dir < 0 && self.step(-1) === self.page) { start.dir = 0; return; }
      start.dir = dir;
      var frac = clamp(Math.abs(dx) / self.pw, 0, 1);
      self.anim = { dir: dir, p: dir > 0 ? frac : 1 - frac, drag: true };
      self.render();
    });
    function up(e) {
      if (!start) return;
      var s = start; start = null;
      var dx = (e.clientX || 0) - s.x, dt = Date.now() - s.t;
      var a = self.anim;
      if (!s.moved || !s.dir) { if (a && a.drag) { self.anim = null; self.render(); } return; }
      var frac = clamp(Math.abs(dx) / self.pw, 0, 1);
      var fast = dt < 260 && frac > 0.08;
      var go = frac > 0.35 || fast;
      self.anim = null;
      if (go) { var a2 = { dir: s.dir, p: s.dir > 0 ? frac : 1 - frac, cancelled: false }; self.anim = a2;
        self.flippingTime = 650 * (1 - frac * 0.55);
        self.animate(s.dir); self.flippingTime = 650;
      } else {
        var back = { dir: -s.dir, p: s.dir > 0 ? frac : 1 - frac, cancelled: false };
        self.anim = back; self.animate(-s.dir);
      }
    }
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    /* touch fallback: some browsers hand us touch events without pointer events */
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
