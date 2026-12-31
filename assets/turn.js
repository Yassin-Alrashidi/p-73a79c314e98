/* Potela turn: a real page turn on CSS 3D transforms.
   A two-faced sheet rotates about the spine with perspective: front face is the
   page you are leaving, back face (pre-rotated 180deg so it reads upright) is the
   page coming over. A shadow sweeps the page underneath and a highlight rides the
   fold. Only transform and opacity change per frame.
   API matches the subset of StPageFlip that app.js uses. */
(function () {
  'use strict';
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
    this.flippingTime = opts.flippingTime || 650;
    this.items = []; this.imgs = [];
    this.h = {};
    this.anim = null;
    this.buildDom();
    this.layout();
    this.bindPointer();
  }

  Turn.prototype.buildDom = function () {
    var host = this.host;
    host.innerHTML = '';
    this.stage = el('tf-stage', 'position:absolute;left:0;top:0;perspective:1500px;perspective-origin:50% 42%;');
    this.under = el('tf-under', 'position:absolute;left:0;top:0;');
    this.shade = el('tf-shade', 'position:absolute;left:0;top:0;opacity:0;pointer-events:none;');
    this.edge = el('tf-edge', 'position:absolute;top:0;width:70px;opacity:0;pointer-events:none;');
    this.sheet = el('tf-sheet', 'position:absolute;top:0;transform-style:preserve-3d;will-change:transform;');
    this.front = el('tf-face tf-front', 'position:absolute;left:0;top:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;overflow:hidden;');
    this.back = el('tf-face tf-back', 'position:absolute;left:0;top:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;overflow:hidden;transform:rotateY(180deg);');
    this.frontImg = document.createElement('img');
    this.backImg = document.createElement('img');
    this.frontImg.style.cssText = 'display:block;width:100%;height:100%;object-fit:fill;';
    this.backImg.style.cssText = 'display:block;width:100%;height:100%;object-fit:fill;';
    this.front.appendChild(this.frontImg);
    this.back.appendChild(this.backImg);
    this.underImgs = [document.createElement('img'), document.createElement('img')];
    this.underImgs.forEach(function (im) { im.style.cssText = 'position:absolute;top:0;display:block;object-fit:fill;'; });
    this.sheet.appendChild(this.front);
    this.sheet.appendChild(this.back);
    this.under.appendChild(this.underImgs[0]);
    this.under.appendChild(this.underImgs[1]);
    this.stage.appendChild(this.under);
    this.stage.appendChild(this.shade);
    this.stage.appendChild(this.edge);
    this.stage.appendChild(this.sheet);
    host.appendChild(this.stage);
    this.sheet.style.display = 'none';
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
    this.shade.style.width = w + 'px';
    this.shade.style.height = h + 'px';
    this.shade.style.background = 'linear-gradient(90deg, rgba(18,26,20,0.42), rgba(18,26,20,0.10))';
    this.edge.style.height = h + 'px';
    this.edge.style.background = 'linear-gradient(270deg, rgba(18,26,20,0.34), rgba(18,26,20,0))';
    this.sheet.style.width = this.pw + 'px';
    this.sheet.style.height = h + 'px';
    this.front.style.width = this.pw + 'px'; this.front.style.height = h + 'px';
    this.back.style.width = this.pw + 'px'; this.back.style.height = h + 'px';
    this.underImgs[0].style.width = this.pw + 'px'; this.underImgs[0].style.height = h + 'px';
    this.underImgs[1].style.width = this.pw + 'px'; this.underImgs[1].style.height = h + 'px';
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

  Turn.prototype.srcOf = function (i) {
    if (i === null || i === undefined || i < 0 || i >= this.imgs.length) return '';
    var im = this.imgs[i];
    return im ? im.src : '';
  };

  /* static view: the page (or spread) you are on */
  Turn.prototype.render = function () {
    var v = this.visible(this.page), W = this.W;
    this.sheet.style.display = 'none';
    this.shade.style.opacity = 0;
    this.edge.style.opacity = 0;
    this.underImgs[1].style.display = 'none';
    if (!this.spread) {
      this.underImgs[0].style.left = '0px';
      this.underImgs[0].src = this.srcOf(v[0]);
      this.underImgs[0].style.display = 'block';
      this.under.style.background = '#F7F3E8';
    } else {
      this.underImgs[0].style.left = '0px';
      this.underImgs[0].src = this.srcOf(v[0]);
      this.underImgs[0].style.display = 'block';
      this.underImgs[1].style.left = this.pw + 'px';
      this.underImgs[1].src = this.srcOf(v[1]);
      this.underImgs[1].style.display = 'block';
      this.under.style.background = '#F7F3E8';
    }
  };

  /* one sheet at rotation t (0..1) heading in dir (+1 forward, -1 back) */
  Turn.prototype.pose = function (dir, t) {
    var pw = this.pw, W = this.W, H = this.ph;
    var a = 180 * t;
    if (dir > 0) {
      var cur = this.visible(this.page), nxt = this.visible(this.step(1));
      /* what lies underneath: the page being revealed */
      if (!this.spread) {
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].src = this.srcOf(nxt[0]);
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].style.display = 'none';
        this.frontImg.src = this.srcOf(cur[0]);
        this.backImg.src = this.srcOf(nxt[0]);
        this.sheet.style.left = '0px';
      } else {
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].src = this.srcOf(cur[0]);
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].style.left = pw + 'px';
        this.underImgs[1].src = this.srcOf(nxt[1]);
        this.underImgs[1].style.display = 'block';
        this.frontImg.src = this.srcOf(cur[1]);
        this.backImg.src = this.srcOf(nxt[0]);
        this.sheet.style.left = pw + 'px';
      }
    } else {
      var prv = this.visible(this.step(-1)), cur2 = this.visible(this.page);
      /* the sheet coming back: front is the page returning, back is where we are */
      if (!this.spread) {
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].src = this.srcOf(prv[0]);
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].style.display = 'none';
        this.frontImg.src = this.srcOf(prv[0]);
        this.backImg.src = this.srcOf(cur2[0]);
        this.sheet.style.left = '0px';
      } else {
        this.underImgs[0].style.left = '0px';
        this.underImgs[0].src = this.srcOf(prv[1]);
        this.underImgs[0].style.display = 'block';
        this.underImgs[1].style.left = pw + 'px';
        this.underImgs[1].src = this.srcOf(cur2[1]);
        this.underImgs[1].style.display = 'block';
        this.frontImg.src = this.srcOf(prv[1]);
        this.backImg.src = this.srcOf(cur2[0]);
        this.sheet.style.left = '0px';
      }
    }
    this.sheet.style.display = 'block';
    this.sheet.style.transformOrigin = 'left center';
    var angle = dir > 0 ? -a : -(180 - a);
    this.sheet.style.transform = 'rotateY(' + angle.toFixed(2) + 'deg)';
    /* shadow on the page underneath, strongest as the sheet passes overhead */
    var mid = Math.sin(Math.PI * clamp(t, 0, 1));
    this.shade.style.opacity = (0.55 * mid).toFixed(3);
    /* a highlight band riding the fold */
    var edgeX = dir > 0 ? (pw * Math.cos(Math.PI * t)) : (pw * Math.cos(Math.PI * (1 - t)));
    this.edge.style.left = Math.round(clamp(edgeX - 70, 0, W - 70)) + 'px';
    this.edge.style.opacity = (0.9 * mid).toFixed(3);
  };

  Turn.prototype.animate = function (dir, fromT, done) {
    var self = this, t0 = null, dur = this.flippingTime, start = clamp(fromT, 0, 1);
    if (this.anim) this.anim.cancelled = true;
    var a = { dir: dir, t: start, cancelled: false };
    this.anim = a;
    function step(ts) {
      if (a.cancelled) return;
      if (t0 === null) t0 = ts;
      var k = clamp((ts - t0) / dur, 0, 1), e = ease(k);
      a.t = dir > 0 ? start + (1 - start) * e : start * (1 - e);
      self.pose(dir, a.t);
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
    this.render();
    this.emit('flip', this.page);
  };

  Turn.prototype.bindPointer = function () {
    var self = this, host = this.host, start = null;
    host.addEventListener('pointerdown', function (e) {
      if (e.target.closest && e.target.closest('#bar,#sheet,#zoom')) return;
      if (self.anim) { self.anim.cancelled = true; self.anim = null; }
      start = { x: e.clientX, y: e.clientY, t: Date.now(), dir: 0, moved: false };
      try { host.setPointerCapture(e.pointerId); } catch (err) {}
    });
    host.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) { start = null; return; }
      if (Math.abs(dx) < 3) return;
      start.moved = true;
      self.dragged = true;
      clearTimeout(self._dt); self._dt = setTimeout(function () { self.dragged = false; }, 420);
      var dir = dx < 0 ? 1 : -1;
      if (self.step(dir) === self.page) { start.dir = 0; return; }
      start.dir = dir;
      var t = clamp(Math.abs(dx) / self.pw, 0, 1);
      self.pose(dir, dir > 0 ? t : 1 - t);
    });
    function up(e) {
      if (!start) return;
      var s = start; start = null;
      var dx = (e.clientX || 0) - s.x, dt = Date.now() - s.t;
      if (!s.moved || !s.dir) { self.render(); return; }
      var t = clamp(Math.abs(dx) / self.pw, 0, 1);
      var fast = dt < 260 && t > 0.08;
      var go = t > 0.3 || fast;
      self.flippingTime = 650 * Math.max(0.35, 1 - t * 0.5);
      if (go) self.animate(s.dir, s.dir > 0 ? t : 1 - t);
      else self.animate(-s.dir, s.dir > 0 ? t : 1 - t);
      setTimeout(function () { self.flippingTime = 650; }, 900);
    }
    host.addEventListener('pointerup', up);
    host.addEventListener('pointercancel', up);
    host.addEventListener('touchstart', function (e) {
      var t = e.touches[0]; if (!t) return;
      host.dispatchEvent(new PointerEvent('pointerdown', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
    }, { passive: true });
    host.addEventListener('touchmove', function (e) {
      var t = e.touches[0]; if (!t) return;
      host.dispatchEvent(new PointerEvent('pointermove', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
    }, { passive: true });
    host.addEventListener('touchend', function (e) {
      var t = e.changedTouches[0]; if (!t) return;
      host.dispatchEvent(new PointerEvent('pointerup', { clientX: t.clientX, clientY: t.clientY, bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch' }));
    }, { passive: true });
  };

  window.St = window.St || {};
  window.St.PageFlip = Turn;
})();
