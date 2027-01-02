/* Potela turn, canvas renderer.
   Same curl as turn.js (the sheet peels from its free edge and rolls up on a
   cylinder), but the sheet is drawn as a textured mesh on a WebGL canvas
   instead of 16 CSS-3D slices, so a frame costs one small draw call and one
   texture instead of re-rasterising large composited layers.
   Textures are downscaled once to screen size (x devicePixelRatio, capped 2)
   and kept; neighbouring pages are decoded ahead. Falls back to turn.js when
   WebGL is unavailable. */
(function () {
  'use strict';
  var Base = window.St.PageFlip;
  if (!Base) return;

  var VERT = [
    'attribute vec2 a_pos;',   /* material px on the sheet, for the texture */
    'attribute vec2 a_xy;',    /* where that point sits on the page */
    'attribute float a_depth;',/* how far it stands off the page */
    'attribute float a_phi;',  /* paper distance from the crease */
    'attribute float a_face;', /* 1 front of the sheet, 0 its back */
    'uniform vec2 u_book;',
    'uniform float u_left;',
    'uniform float u_rot;',
    'uniform float u_D;',
    'uniform vec2 u_size;',
    'uniform vec2 u_pad;',
    'varying vec2 v_uv;',
    'varying float v_dd;',
    'varying float v_face;',
    'varying vec2 v_sxy;',
    'void main(){',
    '  float X = u_left + a_xy.x;',
    '  float Y = a_xy.y;',
    '  float Z = a_depth;',
    '  float cy = u_book.y * 0.5;',
    '  float c = cos(u_rot), s = sin(u_rot);',
    '  float dx = X - u_left, dy = Y - cy;',
    '  float RX = u_left + dx * c - dy * s;',
    '  float RY = cy + dx * s + dy * c;',
    '  float k = u_D / (u_D - Z);',
    '  float ox = u_book.x * 0.5, oy = u_book.y * 0.45;',
    '  float px = ox + (RX - ox) * k;',
    '  float py = oy + (RY - oy) * k;',
    '  v_uv = vec2(a_pos.x / u_size.x, a_pos.y / u_size.y);',
    '  v_dd = a_phi;',
    '  v_face = a_face;',
    '  v_sxy = vec2(px - u_left, py);',
    '  float dz = clamp(0.5 - Z / (2.0 * u_size.x), 0.0, 1.0);',
    '  gl_Position = vec4((px + u_pad.x) / u_book.x * 2.0 - 1.0, 1.0 - (py + u_pad.y) / u_book.y * 2.0, dz, 1.0);',
    '}'
  ].join('\n');

  var FRAG = [
    'precision mediump float;',
    'uniform sampler2D u_tex;',
    'uniform float u_hasTex;',
    'uniform float u_R;',     /* radius of the curl at the crease */
    'uniform float u_RW;',    /* width of the roll, px of paper */
    'uniform vec2 u_rn;',     /* in-page direction the roll faces: toward the page */
    'uniform vec3 u_paperA;',
    'varying vec2 v_uv;',
    'varying float v_dd;',    /* paper distance travelled from the crease */
    'varying float v_face;',
    'varying vec2 v_sxy;',
    'uniform vec2 u_size;',
    'uniform vec2 u_corner;',
    'uniform float u_rc;',
    'uniform vec4 u_ib;',
    'uniform float u_dmax;',
    'uniform float u_face;',   /* 1 while the sheet's printed side faces the viewer */
    'const vec3 LIGHT = vec3(-0.6139, -0.7894, 0.0000);',  /* low light, from the top left */
    'void main(){',
    /* the sheet is the back of the paper that has turned: white, and never
       clipped — a folded sheet is bigger than the page it came from, so it
       hangs over the page's edge instead of stopping at it */
    '  if (v_dd < -0.5) discard;',
    /* while the sheet is still on its way over we are looking at its printed
       face: that is the page itself, so it carries the page's own image, only
       darkened as it leans away from the light */
    '  if (u_face > 0.5) {',
    '    vec3 fc = texture2D(u_tex, v_uv).rgb;',
    '    float lean = clamp(1.0 - abs(v_dd) / max(u_dmax * 1.4, 1.0), 0.0, 1.0);',
    '    gl_FragColor = vec4(fc * mix(0.80, 1.0, lean * 0.55), 1.0);',
    '    return;',
    '  }',
    /* the back of the sheet is blank paper: white, opaque, with the faintest
       shading — a hair darker where it meets the crease, then flat */
    '  float d = max(v_dd, 0.0);',
    '  float fr = clamp(d / max(u_dmax, 1.0), 0.0, 1.0);',
    /* darkest right at the crease, easing off toward the free edge, with the
       rolled lip catching a little more shadow again */
    '  float shade = 0.905 + 0.095 * smoothstep(0.0, 0.55, fr);',
    '  shade -= 0.045 * exp(-pow((d - 2.0) / 4.0, 2.0));',
    '  shade -= 0.055 * smoothstep(0.88, 1.0, fr);',
    '  vec3 col = u_paperA * shade;',
    /* the back of the paper still carries the faintest ghost of what is
       printed on its face, the way the reference's does */
    '  if (u_hasTex > 0.5) { vec3 gh = texture2D(u_tex, v_uv).rgb; col = mix(col, col * gh, 0.05); }',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  /* the two pages that lie under the sheet, drawn by the same GL pass so the
     page can never vanish while a finger is dragging: one quad per page, the
     half of it on the wrong side of the crease is thrown away */
  var UVERT = [
    'attribute vec2 a_p;',
    'uniform vec2 u_book;',
    'uniform vec2 u_pad;',
    'uniform vec2 u_size;',
    'uniform float u_left;',
    'uniform vec2 u_n;',
    'uniform float u_cs;',
    'varying vec2 v_uv;',
    'varying float v_np;',
    'void main(){',
    '  v_uv = vec2((a_p.x - u_left) / u_size.x, a_p.y / u_size.y);',
    '  v_np = dot(a_p, u_n) - u_cs;',
    '  float px = a_p.x + u_pad.x, py = a_p.y + u_pad.y;',
    '  gl_Position = vec4(px / u_book.x * 2.0 - 1.0, 1.0 - py / u_book.y * 2.0, 0.95, 1.0);',
    '}'
  ].join('\n');

  var UFRAG = [
    'precision mediump float;',
    'uniform sampler2D u_tex;',
    'uniform float u_side;',
    'varying vec2 v_uv;',
    'varying float v_np;',
    'void main(){',
    '  if (u_side > 0.0) { if (v_np < 0.0) discard; } else { if (v_np > 0.0) discard; }',
    '  gl_FragColor = vec4(texture2D(u_tex, v_uv).rgb, 1.0);',
    '}'
  ].join('\n');

  var SVERT = [
    'attribute vec2 a_p;',
    'attribute float a_g;',
    'uniform vec2 u_book;',
    'varying float v_u;',
    'varying float v_y;',
    'void main(){',
    '  v_u = a_g; v_y = a_p.y;',
    '  gl_Position = vec4(a_p.x * 2.0 - 1.0, 1.0 - a_p.y * 2.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  var SFRAG = [
    'precision mediump float;',
    'uniform vec4 u_rect;',    /* x, w, in stage fraction */
    'uniform float u_a;',
    'uniform vec3 u_col;',
    'uniform vec4 u_stops;',
    'varying float v_u;',
    'varying float v_y;',
    'void main(){',
    '  float u = (v_u - u_rect.x) / max(0.0001, u_rect.y);',
    '  if (u < 0.0 || u > 1.0) discard;',
    '  float a = u < 0.3333 ? mix(u_stops.x, u_stops.y, u / 0.3333)',
    '          : u < 0.6667 ? mix(u_stops.y, u_stops.z, (u - 0.3333) / 0.3333)',
    '          : mix(u_stops.z, u_stops.w, (u - 0.6667) / 0.3333);',
    '  float al = a * u_a;',
    '  gl_FragColor = vec4(u_col * al, al);',   /* the canvas is premultiplied */
    '}'
  ].join('\n');

  function compile(gl, vs, fs) {
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  function GL(host, opts) { Base.call(this, host, opts); }
  GL.prototype = Object.create(Base.prototype);
  GL.prototype.constructor = GL;

  GL.supported = function () {
    try {
      var c = document.createElement('canvas');
      return !!(c.getContext('webgl') || c.getContext('experimental-webgl'));
    } catch (e) { return false; }
  };

  GL.prototype.buildDom = function () {
    var host = this.host;
    host.innerHTML = '';
    function el(cls, css) { var d = document.createElement('div'); d.className = cls; if (css) d.style.cssText = css; return d; }
    this.stage = el('tf-stage', 'position:absolute;left:0;top:0;');
    this.under = el('tf-under', 'position:absolute;left:0;top:0;');
    this.underImgs = [document.createElement('img'), document.createElement('img')];
    this.underImgs.forEach(function (im) { im.style.cssText = 'position:absolute;top:0;display:block;object-fit:fill;'; });
    this.under.appendChild(this.underImgs[0]);
    this.under.appendChild(this.underImgs[1]);
    this.stage.appendChild(this.under);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'tf-gl';
    this.canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;display:block;';
    this.stage.appendChild(this.canvas);
    host.appendChild(this.stage);
    this.gl = this.canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, depth: true, preserveDrawingBuffer: false })
      || this.canvas.getContext('experimental-webgl', { alpha: true, antialias: true });
    if (!this.gl) throw new Error('no webgl');
    this.prog = compile(this.gl, VERT, FRAG);
    this.sprog = compile(this.gl, SVERT, SFRAG);
    this.uprog = compile(this.gl, UVERT, UFRAG);
    this.ua = { p: this.gl.getAttribLocation(this.uprog, 'a_p') };
    this.uu = {};
    ['u_book', 'u_pad', 'u_size', 'u_left', 'u_n', 'u_cs', 'u_tex', 'u_side'].forEach(function (n) { this.uu[n] = this.gl.getUniformLocation(this.uprog, n); }, this);
    this.ubuf = this.gl.createBuffer();
    this.a = {
      pos: this.gl.getAttribLocation(this.prog, 'a_pos'),
      xy: this.gl.getAttribLocation(this.prog, 'a_xy'),
      depth: this.gl.getAttribLocation(this.prog, 'a_depth'),
      phi: this.gl.getAttribLocation(this.prog, 'a_phi'),
      face: this.gl.getAttribLocation(this.prog, 'a_face')
    };
    this.u = {};
    ['u_book', 'u_left', 'u_rot', 'u_D', 'u_size', 'u_pad', 'u_tex', 'u_hasTex', 'u_paperA', 'u_R', 'u_RW', 'u_rn', 'u_corner', 'u_rc', 'u_ib', 'u_dmax', 'u_face'].forEach(function (n) { this.u[n] = this.gl.getUniformLocation(this.prog, n); }, this);
    this.sa = { p: this.gl.getAttribLocation(this.sprog, 'a_p'), g: this.gl.getAttribLocation(this.sprog, 'a_g') };
    this.su = {};
    ['u_book', 'u_rect', 'u_a', 'u_col', 'u_stops'].forEach(function (n) { this.su[n] = this.gl.getUniformLocation(this.sprog, n); }, this);
    this.texCache = {};
    this.texList = [];
    this.buf = this.gl.createBuffer();
    this.sbuf = this.gl.createBuffer();
    this.M = 112;
    this.K = 148;
    this.mesh = new Float32Array((this.M + 1) * (this.K + 1) * 6 * 7);
    this.sverts = new Float32Array(18);
    this.gl.disable(this.gl.DEPTH_TEST);
    this.gl.enable(this.gl.BLEND);
    this.gl.blendFunc(this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA);
    this.gl.clearColor(0, 0, 0, 0);
  };

  GL.prototype.layout = function () {
    var w = this.spread ? this.pw * 2 : this.pw, h = this.ph;
    var dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    this.dpr = dpr;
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
    /* the canvas reaches past the page on every side, so a lifted corner can
       stand outside the book instead of being cut at its edge */
    var pad = this.pad = 46;
    this.canvas.width = Math.round((w + pad * 2) * dpr);
    this.canvas.height = Math.round((h + pad * 2) * dpr);
    this.canvas.style.width = (w + pad * 2) + 'px';
    this.canvas.style.height = (h + pad * 2) + 'px';
    this.canvas.style.left = (-pad) + 'px';
    this.canvas.style.top = (-pad) + 'px';
    this.W = w;
    this._bg = null;
    this.clear();
    this.render();
  };

  GL.prototype.clear = function () {
    var gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  /* one texture per page, sized to the screen (x dpr, capped 2), kept */
  GL.prototype.texture = function (src) {
    if (!src) return null;
    var t = this.texCache[src];
    if (t !== undefined) return t;
    this.texCache[src] = null;
    var self = this, img = null, imgs = this.imgs || [];
    for (var i = 0; i < imgs.length; i++) { if (imgs[i] && imgs[i].src === src) { img = imgs[i]; break; } }
    if (!img) return null;
    var tw = Math.min(1024, Math.round(this.pw * this.dpr)), th = Math.min(1448, Math.round(this.ph * this.dpr));
    var done = function (bmp) {
      var gl = self.gl;
      var tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp); }
      catch (e) { gl.deleteTexture(tex); return; }
      self.texCache[src] = tex;
      self.texList.push(tex);
      if (self._bg === src) { self._tex = tex; self.pose(self._dir, self._t); }
    };
    if (window.createImageBitmap && img.decode) {
      img.decode().then(function () {
        return createImageBitmap(img, { resizeWidth: tw, resizeHeight: th, resizeQuality: 'high' });
      }).then(done).catch(function () { });
    }
    return null;
  };

  GL.prototype.ahead = function () {
    var p = this.page, i;
    for (i = p - 1; i <= p + 2; i++) {
      if (i >= 0 && i < (this.imgs || []).length) this.texture(this.srcOf(i));
    }
  };

  /* the pages under the sheet, drawn on the canvas: the half of the page on
     the sheet's side of the crease is thrown away, so what shows through is
     the page being turned on one side and the page underneath on the other,
     exactly as the reference does from its first frame */
  GL.prototype.drawUnder = function (nx, ny, cs, dir) {
    if (this.spread) return false;
    var gl = this.gl, pw = this.pw, h = this.ph, cur = this.visible(this.page);
    var srcL, srcR;
    if (dir > 0) {
      var nxt = this.visible(this.step(1));
      srcL = this.srcOf(cur[0]); srcR = this.srcOf(nxt[0]);
    } else {
      var prv = this.visible(this.step(-1));
      srcL = this.srcOf(prv[0]); srcR = this.srcOf(cur[0]);
    }
    var tL = this.texture(srcL), tR = this.texture(srcR);
    if (!tL || !tR) return false;      /* still uploading: the DOM layers stay in charge */
    var quad = new Float32Array([0, 0, pw, 0, pw, h, 0, 0, pw, h, 0, h]);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.uprog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ubuf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.ua.p);
    gl.vertexAttribPointer(this.ua.p, 2, gl.FLOAT, false, 8, 0);
    gl.uniform2f(this.uu.u_book, this.W + this.pad * 2, h + this.pad * 2);
    gl.uniform2f(this.uu.u_pad, this.pad, this.pad);
    gl.uniform2f(this.uu.u_size, pw, h);
    gl.uniform1f(this.uu.u_left, 0);
    gl.uniform2f(this.uu.u_n, nx, ny);
    gl.uniform1f(this.uu.u_cs, cs);
    gl.uniform1i(this.uu.u_tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tL);
    gl.uniform1f(this.uu.u_side, -1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindTexture(gl.TEXTURE_2D, tR);
    gl.uniform1f(this.uu.u_side, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    /* the canvas has them now: the DOM copies would only fight it */
    this.underImgs[0].style.display = 'none';
    this.underImgs[1].style.display = 'none';
    return true;
  };

  GL.prototype.setSrc = function (im, src, left) {
    if (im._src !== src) { im._src = src; im.src = src; }
    if (im.style.display !== (src ? 'block' : 'none')) im.style.display = src ? 'block' : 'none';
    if (left !== undefined && im._left !== left) { im._left = left; im.style.left = left + 'px'; }
  };

  GL.prototype.render = function () {
    var v = this.visible(this.page);
    var s0 = this.srcOf(v[0]), s1 = this.spread ? this.srcOf(v[1]) : '';
    this.setSrc(this.underImgs[0], s0 || '', 0);
    this.setSrc(this.underImgs[1], s1 || '', this.pw);
    /* a finished portrait turn leaves both under-layers clipped to nothing;
       without this the flat page stays invisible until a reload */
    this.underImgs[0].style.clipPath = 'none';
    this.underImgs[1].style.clipPath = 'none';
    this._bg = null;
    this._dir = 0;
    this.fold = null;
    this.clear();
    this.ahead();
  };

  GL.prototype.prewarm = function () {
    this.ahead();
    var self = this;
    if (this._warm) return;
    this._warm = true;
    /* compile the sheet path once off-screen so the first gesture is pure draw */
    requestAnimationFrame(function () { try { self.pose(1, 0.02); self.pose(1, 0); } catch (e) { } self.render(); });
  };

  GL.prototype.pose = function (dir, t) {
    var pw = this.pw, h = this.ph, gl = this.gl, self = this;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    this._dir = dir; this._t = t;
    var sheetSrc, sheetLeft = 0;
    var fNX, fNY, cs;
    /* the fold runs on a fixed diagonal, the way the reference's does: the
       crease always crosses the page from one edge to the other, so the paper
       that has turned is always a region of the page, never a strip. only its
       offset slides across the page as the drag goes on. */
    var FD = this.fold;
    var useF = !!(FD && isFinite(FD.nx) && isFinite(FD.cs0));
    if (useF) { fNX = FD.nx; fNY = FD.ny; }
    else { fNX = dir > 0 ? -1 : 1; fNY = 0; }
    /* the crease starts at the page's own edge, where the finger took hold of
       it, and sweeps straight across to the far edge as the drag goes on, so
       the paper that has turned grows in step with the finger from nothing. */
    var pcs = [[0, 0], [pw, 0], [0, h], [pw, h]], vMx = -1e9, vMn = 1e9, ci, cvv;
    for (ci = 0; ci < 4; ci++) {
      cvv = pcs[ci][0] * fNX + pcs[ci][1] * fNY;
      if (cvv > vMx) vMx = cvv;
      if (cvv < vMn) vMn = cvv;
    }
    if (useF) {
      /* while the finger holds, the crease stays where the drag put it; once
         the finger is gone the crease keeps sweeping to the far edge, so the
         sheet finishes its turn instead of freezing and snapping */
      var f0 = (typeof FD.t0 === 'number') ? FD.t0 : 0;
      cs = (t > f0 + 1e-4 && f0 < 0.999) ? (FD.cs0 + (vMn - FD.cs0) * ((t - f0) / (1 - f0))) : FD.cs0;
      var th0 = (typeof FD.th === 'number') ? FD.th : Math.PI;
      FD.th = Math.max(th0, Math.PI * (0.73 + 0.27 * Math.min(1, t / 0.85)));
    } else {
      cs = vMn + (vMx - vMn) * t;
    }
    var fcx = fNX * cs, fcy = fNY * cs;
    if (dir > 0) {
      var cur = this.visible(this.page), nxt = this.visible(this.step(1));
      if (!this.spread) {
        /* left of the fold the page being turned is still flat on the book;
           right of it the page underneath is already showing, as in the
           reference, where the page under is visible from the first frame */
        this.setSrc(this.underImgs[0], this.srcOf(cur[0]), 0);
        this.setSrc(this.underImgs[1], this.srcOf(nxt[0]), 0);
        /* the page under is already showing on the far side of the fold,
           the page being turned still shows on this side of it */
        var big = (pw + h) * 3;
        var dx = -fNY, dy = fNX;
        var ax = fcx + dx * big, ay = fcy + dy * big;
        var bx = fcx - dx * big, by = fcy - dy * big;
        var poly = function (sgn) {
          var p1 = ax.toFixed(1) + 'px ' + ay.toFixed(1) + 'px';
          var p2 = bx.toFixed(1) + 'px ' + by.toFixed(1) + 'px';
          var p3 = (bx + sgn * fNX * big).toFixed(1) + 'px ' + (by + sgn * fNY * big).toFixed(1) + 'px';
          var p4 = (ax + sgn * fNX * big).toFixed(1) + 'px ' + (ay + sgn * fNY * big).toFixed(1) + 'px';
          return 'polygon(' + p1 + ', ' + p2 + ', ' + p3 + ', ' + p4 + ')';
        };
        this.underImgs[0].style.clipPath = poly(-1);   /* the page being turned, left of the crease */
        this.underImgs[1].style.clipPath = poly(1);    /* the page under it, already showing right of the crease */
        sheetSrc = this.srcOf(cur[0]); sheetLeft = 0;
        /* the sheet's back is blank paper, as in the reference */
        this._backTex = null;
      } else {
        this.setSrc(this.underImgs[0], this.srcOf(cur[0]), 0);
        this.setSrc(this.underImgs[1], this.srcOf(nxt[1]), this.pw);
        sheetSrc = this.srcOf(cur[1]); sheetLeft = pw;
        this._backTex = this.texCache[this.srcOf(nxt[1])] || null;
      }
    } else {
      var prv = this.visible(this.step(-1)), cur2 = this.visible(this.page);
      if (!this.spread) {
        this.setSrc(this.underImgs[0], this.srcOf(cur2[0]), 0);
        this.setSrc(this.underImgs[1], '', 0);
        sheetSrc = this.srcOf(prv[0]); sheetLeft = 0;
        this._backTex = this.texCache[this.srcOf(cur2[0])] || null;
      } else {
        this.setSrc(this.underImgs[0], this.srcOf(cur2[0]), 0);
        this.setSrc(this.underImgs[1], this.srcOf(cur2[1]), this.pw);
        sheetSrc = this.srcOf(prv[1]); sheetLeft = pw;
        this._backTex = this.texCache[this.srcOf(cur2[1])] || null;
      }
    }

    /* the pages under the sheet, drawn here instead of clipped in the DOM:
       a clip-path that fails on one phone leaves the page blank for the whole
       turn, which is exactly what the reference viewer never does */
    if (this._bg !== sheetSrc) {
      this._bg = sheetSrc;
      this._tex = this.texCache[sheetSrc] || null;
      if (this._tex === undefined || this._tex === null) this.texture(sheetSrc);
    }
    this.ahead();

    /* the sheet is the paper that has turned: the part of the page on the
       finger's side of a straight crease, folded flat over that crease. Its
       back is white paper and it is never clipped: folded paper is bigger
       than the page it came from, so it hangs over the page's edge. */
    var R = 1;
    var M = this.M, K = this.K, i, j, k;
    var nX = fNX, nY = fNY, tX = -fNY, tY = fNX;
    /* the sheet's own cut edge sits a little outside the page's border */
    /* the turned paper is bigger than the page it came from: once the drag is
       near its end it hangs out past the page's edge, as in the reference */
    var ov = 4;
    var cc = [[-ov, -ov], [pw + ov, -ov], [pw + ov, h + ov], [-ov, h + ov]];
    var cu = [], cv2 = [], uMin = 1e9, uMax = -1e9, vMin = 1e9, vMax = -1e9, biC = 0;
    for (k = 0; k < 4; k++) {
      var uu0 = cc[k][0] * tX + cc[k][1] * tY, vv0 = cc[k][0] * nX + cc[k][1] * nY;
      cu.push(uu0); cv2.push(vv0);
      if (uu0 < uMin) uMin = uu0;
      if (uu0 > uMax) uMax = uu0;
      if (vv0 < vMin) vMin = vv0;
      if (vv0 > vMax) { vMax = vv0; biC = k; }
    }
    var usp = Math.max(1, uMax - uMin);
    var bow = 0;
    var lo = [], hi = [];
    for (i = 0; i <= M; i++) {
      var uq = uMin + usp * (i / M), vl = 1e9, vh = -1e9;
      for (k = 0; k < 4; k++) {
        var k2 = (k + 1) % 4;
        if (cu[k] === cu[k2]) continue;
        if (uq < Math.min(cu[k], cu[k2]) || uq > Math.max(cu[k], cu[k2])) continue;
        var vi = cv2[k] + (cv2[k2] - cv2[k]) * (uq - cu[k]) / (cu[k2] - cu[k]);
        if (vi < vl) vl = vi;
        if (vi > vh) vh = vi;
      }
      lo.push(vl); hi.push(vh);
    }
    var arr = this.mesh, n = 0;
    var gx = [], gy = [], gz = [], gp = [], qx = [], qy = [], wcolA = [];
    /* the fold angle: 0 leaves the paper flat on the page, PI folds it right
       over. In between the paper stands up off the page and, seen from the
       front, shrinks to the thin strip the reference shows while the sheet is
       still on its way over. */
    var th = (this.fold && typeof this.fold.th === 'number') ? this.fold.th : Math.PI;
    var cth = Math.cos(th), sth = Math.sin(th);
    window.__dbgFold = { th: +th.toFixed(3), cs: +cs.toFixed(1), has: !!this.fold, t: +t.toFixed(3) };
    for (i = 0; i <= M; i++) {
      var uuu = uMin + usp * (i / M);
      var v0 = Math.max(cs, lo[i]), v1 = Math.min(vMax + ov, hi[i]);
      if (v1 < v0) v1 = v0;
      /* a column with no width is a sliver: the lip pushes its two edges apart
         and the rasteriser draws the needle you see coming off the sheet */
      var wcol = (v1 - v0) > 0.75;
      wcolA[i] = wcol;
      gx.push([]); gy.push([]); gz.push([]); gp.push([]); qx.push([]); qy.push([]);
      for (j = 0; j <= K; j++) {
        var vv = v0 + (v1 - v0) * (j / K);
        var dd = vv - cs;                        /* paper distance from the crease */
        var Xp = uuu * tX + vv * nX, Yp = uuu * tY + vv * nY;
        /* the sheet is the paper that has turned, swung about the crease by th:
           at th = PI it lies mirrored on top of the page, its free edge under
           the finger; at th = PI/2 it stands straight up out of the page. */
        var mx = Xp + dd * (cth - 1) * nX, my = Yp + dd * (cth - 1) * nY;
        var mz = dd * sth * 0.62;
        qx[i].push(Xp); qy[i].push(Yp);           /* where the paper sits on the page */
        gx[i].push(mx); gy[i].push(my);
        var fr = dd / Math.max(1, vMax - cs);
        /* the free edge is a rolled lip, not a cut line: the last stretch of
           paper bends back on itself and lifts off the page */
        var roll = Math.max(0, (fr - 0.82) / 0.18);
        var lip = Math.sin(Math.min(1, roll) * Math.PI * 0.5);
        /* the curl must not push past the sheet's own outer edge, or its tip
           shows as a detached tab hanging below the page */
        var lipD = Math.min(lip * 14, Math.max(0, (vMax + ov) - vv));
        var bx2 = mx + lipD * nX, by2 = my + lipD * nY;
        gx[i].push(bx2); gy[i].push(by2);
        qx[i].push(Xp + lipD * nX); qy[i].push(Yp + lipD * nY);
        gz[i].push(mz + (24 * Math.pow(fr, 2.2) + 40 * lip * lip) * Math.max(0.15, Math.abs(sth)));
        gp[i].push(dd);
      }
    }
    for (i = 0; i < M; i++) {
      if (!(wcolA[i] && wcolA[i + 1])) continue;
      for (j = 0; j < K; j++) {
        var quad = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]];
        for (k = 0; k < 6; k++) {
          var cq = quad[k][0], rw = quad[k][1];
          arr[n++] = qx[cq][rw]; arr[n++] = qy[cq][rw];     /* material uv */
          arr[n++] = gx[cq][rw]; arr[n++] = gy[cq][rw];     /* page position */
          arr[n++] = gz[cq][rw];                            /* lift */
          arr[n++] = gp[cq][rw];
          arr[n++] = gp[cq][rw] / Math.max(1, gp[cq][K]);    /* 0 at the crease, 1 at the free edge */
        }
      }
    }
    this._peel = { cs: cs, bow: bow, uMin: uMin, usp: usp, lo: lo, hi: hi,
                   tX: tX, tY: tY, nX: nX, nY: nY, R: R, M: M };
    this._edgeX = pw;
    var tilt = 0;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.drawUnder(fNX, fNY, cs, dir);
    gl.disable(gl.DEPTH_TEST);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr.subarray(0, n), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.a.pos);
    gl.vertexAttribPointer(this.a.pos, 2, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(this.a.xy);
    gl.vertexAttribPointer(this.a.xy, 2, gl.FLOAT, false, 28, 8);
    gl.enableVertexAttribArray(this.a.depth);
    gl.vertexAttribPointer(this.a.depth, 1, gl.FLOAT, false, 28, 16);
    gl.enableVertexAttribArray(this.a.phi);
    gl.vertexAttribPointer(this.a.phi, 1, gl.FLOAT, false, 28, 20);
    gl.enableVertexAttribArray(this.a.face);
    gl.vertexAttribPointer(this.a.face, 1, gl.FLOAT, false, 28, 24);
    gl.uniform2f(this.u.u_book, this.W + this.pad * 2, h + this.pad * 2);
    gl.uniform2f(this.u.u_pad, this.pad, this.pad);
    gl.uniform1f(this.u.u_left, sheetLeft);
    gl.uniform1f(this.u.u_rot, tilt);
    gl.uniform1f(this.u.u_D, 1500);
    gl.uniform2f(this.u.u_size, pw, h);
    gl.uniform3f(this.u.u_paperA, 0.986, 0.986, 0.982);
    gl.uniform1f(this.u.u_R, R);
    gl.uniform2f(this.u.u_rn, -nX, -nY);
    gl.uniform1f(this.u.u_RW, pw * 0.085);
    gl.uniform1f(this.u.u_dmax, Math.max(1, vMax - cs));
    gl.uniform1f(this.u.u_face, (this.fold && Math.cos(this.fold.th || Math.PI) > 0.12) ? 1 : 0);
    /* the roll faces the turned paper */
    gl.uniform2f(this.u.u_rn, -nX, -nY);
    void R;
    /* one draw: the front of the sheet carries the page being turned, the
       back is blank paper */
    if (this._tex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this._tex);
      gl.uniform1i(this.u.u_tex, 0);
      gl.uniform1f(this.u.u_hasTex, 1);
    } else {
      gl.uniform1f(this.u.u_hasTex, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, n / 6);
    this.peelShadow(0.21 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))));
    void self;
  };

  /* the crease handed in by the drag: normal (the way the finger travelled)
     and the offsets the crease starts and ends at, along that normal */
  GL.prototype.setFold = function (nx, ny, cs0, csEnd, th, t0) {
    this.fold = { nx: nx, ny: ny, cs0: cs0, csEnd: csEnd,
                  th: (typeof th === 'number' ? th : Math.PI),
                  t0: (typeof t0 === 'number' ? t0 : 0) };
  };

  /* a band that follows the bowed fold line. o0..o1 are offsets measured
     from the crease in px, positive on the sheet side, negative on the page */
  GL.prototype.strip = function (left, o0, o1, col, a, stops) {
    var gl = this.gl, W = this.W, h = this.ph, F = this._fold;
    if (!F) return;
    var N = 24, pts = [], i;
    var span = Math.max(1, F.s1 - F.s0);
    for (i = 0; i <= N; i++) {
      var sN = i / N, sv = F.s0 + span * sN;
      var b = (F.bow || 0) * Math.sin(Math.PI * sN);
      var lx = left + F.cx + F.dx * sv, ly = F.cy + F.dy * sv;
      pts.push([lx + F.nX * (b - o0), ly + F.nY * (b - o0), 0]);
      pts.push([lx + F.nX * (b - o1), ly + F.nY * (b - o1), 1]);
    }
    var tris = [];
    for (i = 0; i < N; i++) {
      var A = pts[i * 2], Bv = pts[i * 2 + 1], C = pts[i * 2 + 2], D = pts[i * 2 + 3];
      tris.push(A, Bv, D, A, D, C);
    }
    var d = new Float32Array(tris.length * 3);
    for (i = 0; i < tris.length; i++) {
      d[i * 3] = (tris[i][0] + this.pad) / (W + this.pad * 2);
      d[i * 3 + 1] = (tris[i][1] + this.pad) / (h + this.pad * 2);
      d[i * 3 + 2] = tris[i][2];
    }
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.sprog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.sa.p);
    gl.vertexAttribPointer(this.sa.p, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(this.sa.g);
    gl.vertexAttribPointer(this.sa.g, 1, gl.FLOAT, false, 12, 8);
    gl.uniform2f(this.su.u_book, W, h);
    gl.uniform3f(this.su.u_col, col[0], col[1], col[2]);
    gl.uniform4f(this.su.u_rect, 0, 1, 0, 0);
    gl.uniform1f(this.su.u_a, a);
    gl.uniform4f(this.su.u_stops, stops[0], stops[1], stops[2], stops[3]);
    gl.drawArrays(gl.TRIANGLES, 0, tris.length);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  };

  /* a soft band on the page just past the crease: the sheet's edge throws a
     short, faint shadow onto the page it has left. no line, no hard edge. */
  GL.prototype.peelShadow = function (a) {
    if (!this._peel || a < 0.01) return;
    var F = this._peel, gl = this.gl, W = this.W, h = this.ph, i;
    var N = 56, quads = [];
    for (i = 0; i < N; i++) {
      var i0 = Math.round(F.M * (i / N)), i1 = Math.round(F.M * ((i + 1) / N));
      var u0 = F.uMin + F.usp * (i / N), u1 = F.uMin + F.usp * ((i + 1) / N);
      var s0 = F.cs + F.bow * Math.sin(Math.PI * (i / N));
      var s1 = F.cs + F.bow * Math.sin(Math.PI * ((i + 1) / N));
      var a0 = Math.min(Math.max(s0 + 1.5, F.lo[i0]), F.hi[i0]), b0 = Math.min(Math.max(s0 + 15, F.lo[i0]), F.hi[i0]);
      var a1 = Math.min(Math.max(s1 + 1.5, F.lo[i1]), F.hi[i1]), b1 = Math.min(Math.max(s1 + 15, F.lo[i1]), F.hi[i1]);
      if (a0 <= b0 || a1 <= b1) continue;
      var A = [u0 * F.tX + a0 * F.nX, u0 * F.tY + a0 * F.nY, 1];
      var B = [u0 * F.tX + b0 * F.nX, u0 * F.tY + b0 * F.nY, 0];
      var C = [u1 * F.tX + a1 * F.nX, u1 * F.tY + a1 * F.nY, 1];
      var D = [u1 * F.tX + b1 * F.nX, u1 * F.tY + b1 * F.nY, 0];
      quads.push(A, B, D, A, D, C);
    }
    if (!quads.length) return;
    var d = new Float32Array(quads.length * 3);
    for (i = 0; i < quads.length; i++) {
      d[i * 3] = (quads[i][0] + this.pad) / (W + this.pad * 2);
      d[i * 3 + 1] = (quads[i][1] + this.pad) / (h + this.pad * 2);
      d[i * 3 + 2] = quads[i][2];
    }
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.sprog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.sa.p);
    gl.vertexAttribPointer(this.sa.p, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(this.sa.g);
    gl.vertexAttribPointer(this.sa.g, 1, gl.FLOAT, false, 12, 8);
    gl.uniform2f(this.su.u_book, W, h);
    gl.uniform3f(this.su.u_col, 0.10, 0.11, 0.10);
    gl.uniform4f(this.su.u_rect, 0, 1, 0, 0);
    gl.uniform1f(this.su.u_a, a);
    gl.uniform4f(this.su.u_stops, 0.0, 0.35, 0.70, 1.0);
    gl.drawArrays(gl.TRIANGLES, 0, quads.length);
  };

  /* the page under the sheet carries a short soft shadow, darkest at the
     crease and gone within about twenty px. no line, no hard edge. */
  GL.prototype.shadows = function (left, f, t) {
    var mid = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
    if (mid < 0.02) return;
    var e = this._fold ? this._fold.edge : 0;
    this.strip(left, e - 30, e - 2, [0.10, 0.11, 0.10], 0.22 * mid, [0.0, 0.12, 0.45, 1.0]);
  };

  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  GL.prototype.animate = function (dir, fromT, done, noStep) {
    var self = this, t0 = null, dur = this.flippingTime;
    var start = fromT < 0 ? 0 : (fromT > 1 ? 1 : fromT);
    if (this.anim) this.anim.cancelled = true;
    var a = { dir: dir, t: start, cancelled: false };
    this.anim = a;
    function step(ts) {
      if (a.cancelled) return;
      if (t0 === null) t0 = ts;
      var k = (ts - t0) / dur; k = k < 0 ? 0 : (k > 1 ? 1 : k);
      var e = ease(k);
      a.t = noStep ? start * (1 - e) : start + (1 - start) * e;
      self.pose(dir, a.t);
      if (k < 1) requestAnimationFrame(step);
      else {
        self.anim = null;
        if (!noStep) self.page = self.step(dir);
        self.render();
        self.emit('flip', self.page);
        if (done) done();
      }
    }
    requestAnimationFrame(step);
  };

  window.St.PageFlipGL = GL;
})();
