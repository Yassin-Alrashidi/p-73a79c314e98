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
    'const vec3 LIGHT = vec3(-0.6139, -0.7894, 0.0000);',  /* low light, from the top left */
    'void main(){',
    /* only the part of the sheet that has turned is drawn: the part still
       lying flat is the page itself, already on the book underneath */
    '  if (v_dd <= 0.001) discard;',
    /* the sheet is clipped to the page's inner rect: it can never paint over
       the page's border, at the top, the bottom or the side */
    '  if (v_sxy.x < u_ib.x || v_sxy.x > u_ib.z || v_sxy.y < u_ib.y || v_sxy.y > u_ib.w) discard;',
    /* the sheet's own corner is rounded, the way paper is */
    '  float qx = abs(v_sxy.x - u_corner.x), qy = abs(v_sxy.y - u_corner.y);',
    '  if (qx < u_rc && qy < u_rc) {',
    '    float ex = u_rc - qx, ey = u_rc - qy;',
    '    if (ex * ex + ey * ey > u_rc * u_rc) discard;',
    '  }',
    /* the flap never reaches past the page: its free edge is the page edge */
    /* the back of the sheet is the blank side of the stock: white, opaque,
       and only the faintest ghost of the print on the other side */
    '  vec3 col = u_paperA;',
    '  if (u_hasTex > 0.5) {',
    '    col = mix(col, texture2D(u_tex, v_uv).rgb, 0.0);',
    '  }',
    /* the crease is tight: the paper turns a quarter turn over ~45 px and
       the last few px are the edge of the sheet itself, brighter than the
       paper just behind it. a narrow fall and a bright lip, not a band. */
    /* the paper turns a quarter turn over the crease, so the surface normal
       swings from lying along the page (at the crease) to pointing straight
       up (on the flat back). one fixed light, and the brightness is the
       normal against it: a dark line in the crease, a lit roll, plain paper
       beyond it. */
    '  float phi = clamp(v_dd / max(1.0, u_R), 0.0, 1.5708);',
    '  vec3 nrm = vec3(cos(phi) * u_rn.x, cos(phi) * u_rn.y, sin(phi));',
    '  vec3 L = normalize(vec3(-0.28, -0.40, 0.87));',
    '  float lit = max(dot(nrm, L), 0.0);',
    '  float shade = 0.910 + 0.080 * clamp(v_face, 0.0, 1.0);',
    '  shade += 0.028 * exp(-pow((v_dd - 3.0) / 2.2, 2.0));',
    '  shade -= 0.075 * (1.0 - smoothstep(0.0, 1.8, v_dd));',
    '  col *= shade;',
    /* the sheet's edge is feathered by a pixel and a half, the way a cut
       edge catches light: hard vector edges read as a polygon, not paper */
    '  float al = smoothstep(0.0, 1.6, v_dd);',
    '  al *= smoothstep(1.0, 0.992, v_face);',
    '  gl_FragColor = vec4(col * al, al);',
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
    this.underImgs.forEach(function (im) { im.style.cssText = 'position:absolute;top:0;display:block;object-fit:fill;border-radius:13px;'; });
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
    this.a = {
      pos: this.gl.getAttribLocation(this.prog, 'a_pos'),
      xy: this.gl.getAttribLocation(this.prog, 'a_xy'),
      depth: this.gl.getAttribLocation(this.prog, 'a_depth'),
      phi: this.gl.getAttribLocation(this.prog, 'a_phi'),
      face: this.gl.getAttribLocation(this.prog, 'a_face')
    };
    this.u = {};
    ['u_book', 'u_left', 'u_rot', 'u_D', 'u_size', 'u_pad', 'u_tex', 'u_hasTex', 'u_paperA', 'u_R', 'u_RW', 'u_rn', 'u_corner', 'u_rc', 'u_ib'].forEach(function (n) { this.u[n] = this.gl.getUniformLocation(this.prog, n); }, this);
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
    if (this.fold) {
      /* the crease follows the finger: its normal is the line the finger
         travelled, and its offset starts at the point the finger grabbed,
         so the grabbed point mirrors onto the finger itself */
      fNX = this.fold.nx; fNY = this.fold.ny;
      cs = this.fold.cs0 + (this.fold.csEnd - this.fold.cs0) * t;
    } else {
      /* a tap or a button turns the page the way the reference does on its
         own: a corner peel sweeping across the book */
      fNX = 0.5; fNY = 0.866;
      var D = 0.5 * pw + fNY * h + 2;
      cs = 0.5 * pw + (-0.5 * pw + D * Math.pow(t, this.easeExp || 1));
    }
    /* the crease of the peel sweeps the page from its near edge to its far
       corner as the drag goes on, so the turned paper covers 0..100% of the
       page. the page underneath is revealed on that same line. */
    var pcs = [[0, 0], [pw, 0], [0, h], [pw, h]], vMx = -1e9, vMn = 1e9, ci, cvv;
    for (ci = 0; ci < 4; ci++) {
      cvv = pcs[ci][0] * fNX + pcs[ci][1] * fNY;
      if (cvv > vMx) vMx = cvv;
      if (cvv < vMn) vMn = cvv;
    }
    cs = vMx + (vMn - vMx - 30) * Math.min(1, t * 1.20);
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
        this.underImgs[0].style.clipPath = poly(1);    /* this side: the page as it is */
        this.underImgs[1].style.clipPath = poly(-1);   /* far side: the page underneath */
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

    if (this._bg !== sheetSrc) {
      this._bg = sheetSrc;
      this._tex = this.texCache[sheetSrc] || null;
      if (this._tex === undefined || this._tex === null) this.texture(sheetSrc);
    }
    this.ahead();

    /* corner peel. the flap is the paper that has turned: it is hinged on a
       curve that runs from one page edge to the other and sweeps across the
       page as the drag goes on. its free edge is the page's own corner, so
       the flap never leaves the page, and its covered area grows from
       nothing to the whole page. */
    var R = pw * 0.075;
    var M = this.M, K = this.K, i, j, k;
    var nX = fNX, nY = fNY, tX = -fNY, tY = fNX;
    /* the sheet that turns lies inside the page's own border, the way the
       reference's does: its free edge is a little inside the page edge */
    var ins = Math.round(pw * 0.031);
    var cc = [[ins, ins], [pw - ins, ins], [pw - ins, h - ins], [ins, h - ins]];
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
    var bow = -0.09 * (vMax - vMin);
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
    /* where the crease actually crosses the page: the bow has to run over
       that span, or the visible part of the arc comes out straight */
    var iA = -1, iB = -1;
    for (i = 0; i <= M; i++) {
      if (cs <= hi[i] && cs >= lo[i]) { if (iA < 0) iA = i; iB = i; }
    }
    if (iA < 0 || iB - iA < 2) { iA = 0; iB = M; }
    var iSpan = Math.max(1, iB - iA);
    var arr = this.mesh, n = 0;
    var gx = [], gy = [], gz = [], gp = [];
    for (i = 0; i <= M; i++) {
      var uuu = uMin + usp * (i / M);
      var sv = Math.max(0, Math.min(1, (i - iA) / iSpan));
      var sc = cs + bow * (1 - 4 * (sv - 0.5) * (sv - 0.5));
      var v0 = Math.max(sc, lo[i]), v1 = Math.max(v0, hi[i]);
      gx.push([]); gy.push([]); gz.push([]); gp.push([]);
      for (j = 0; j <= K; j++) {
        var vv = v0 + (v1 - v0) * (j / K);
        var dd = vv - sc;
        var Z = 2 * R * Math.max(0, 1 - dd / (2.4 * R));
        /* the lift dies out at the page edge, so the turned paper's free edge
           stays on the page's own boundary instead of bulging past it */
        var Xp = uuu * tX + vv * nX, Yp = uuu * tY + vv * nY;
        var eD = Math.min(Math.min(Xp, pw - Xp), Math.min(Yp, h - Yp));
        Z *= Math.max(0, Math.min(1, eD / 45));
        gx[i].push(Xp); gy[i].push(Yp);
        gz[i].push(Z); gp[i].push(dd);
      }
    }
    for (i = 0; i < M; i++) {
      for (j = 0; j < K; j++) {
        var quad = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]];
        for (k = 0; k < 6; k++) {
          var cq = quad[k][0], rw = quad[k][1];
          arr[n++] = gx[cq][rw]; arr[n++] = gy[cq][rw];     /* material uv */
          arr[n++] = gx[cq][rw]; arr[n++] = gy[cq][rw];     /* page position */
          arr[n++] = gz[cq][rw];                            /* lift */
          arr[n++] = gp[cq][rw];
          arr[n++] = gp[cq][rw] / Math.max(1, gp[cq][K]);    /* 0 at the crease, 1 at the free edge */
        }
      }
    }
    gl.uniform2f(this.u.u_corner, cc[biC][0], cc[biC][1]);
    gl.uniform4f(this.u.u_ib, ins - 1, ins - 1, pw - ins + 1, h - ins + 1);
    gl.uniform1f(this.u.u_rc, 13);
    this._peel = { cs: cs, bow: bow, uMin: uMin, usp: usp, lo: lo, hi: hi,
                   tX: tX, tY: tY, nX: nX, nY: nY, R: R, M: M };
    this._edgeX = pw;
    var tilt = (this.tilt || 0) * Math.sin(Math.PI * t);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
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
    gl.uniform1f(this.u.u_D, 900);
    gl.uniform2f(this.u.u_size, pw, h);
    gl.uniform3f(this.u.u_paperA, 0.986, 0.986, 0.982);
    gl.uniform1f(this.u.u_R, R);
    gl.uniform2f(this.u.u_rn, -nX, -nY);
    gl.uniform1f(this.u.u_RW, pw * 0.085);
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
    this.peelShadow(0.40 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))));
    void self;
  };

  /* the crease handed in by the drag: normal (the way the finger travelled)
     and the offsets the crease starts and ends at, along that normal */
  GL.prototype.setFold = function (nx, ny, cs0, csEnd) {
    this.fold = { nx: nx, ny: ny, cs0: cs0, csEnd: csEnd };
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

  /* a soft band just outside the peel curve, on the page side */
  GL.prototype.peelShadow = function (a) {
    if (!this._peel || a < 0.01) return;
    var F = this._peel, gl = this.gl, W = this.W, h = this.ph, i;
    var N = 56, quads = [];
    for (i = 0; i < N; i++) {
      var i0 = Math.round(F.M * (i / N)), i1 = Math.round(F.M * ((i + 1) / N));
      var u0 = F.uMin + F.usp * (i / N), u1 = F.uMin + F.usp * ((i + 1) / N);
      var s0 = F.cs + F.bow * Math.sin(Math.PI * (i / N));
      var s1 = F.cs + F.bow * Math.sin(Math.PI * ((i + 1) / N));
      var a0 = Math.min(s0 - 2, F.hi[i0]), b0 = Math.max(s0 - 52, F.lo[i0]);
      var a1 = Math.min(s1 - 2, F.hi[i1]), b1 = Math.max(s1 - 52, F.lo[i1]);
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
