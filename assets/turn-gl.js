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
    'attribute vec2 a_pos;',   /* material px on the sheet */
    'attribute vec2 a_srf;',   /* bent surface: x on the plane, z depth */
    'attribute float a_phi;',  /* curl angle at this vertex */
    'attribute float a_face;', /* 1 front of the sheet, 0 its back */
    'uniform vec2 u_book;',    /* stage size in css px */
    'uniform float u_left;',   /* sheet left edge in stage px */
    'uniform float u_rot;',
    'uniform float u_D;',
    'uniform vec2 u_size;',
    'varying vec2 v_uv;',
    'varying float v_phi;',
    'varying float v_face;',
    'void main(){',
    '  float X = u_left + a_srf.x;',
    '  float Y = a_pos.y;',
    '  float Z = a_srf.y;',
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
    '  v_phi = a_phi;',
    '  v_face = a_face;',
    '  float dz = clamp(0.5 - Z / (2.0 * u_size.x), 0.0, 1.0);',
    '  gl_Position = vec4(px / u_book.x * 2.0 - 1.0, 1.0 - py / u_book.y * 2.0, dz, 1.0);',
    '}'
  ].join('\n');

  var FRAG = [
    'precision mediump float;',
    'uniform sampler2D u_tex;',
    'uniform float u_hasTex;',
    'uniform float u_back;',
    'uniform vec3 u_paperA, u_paperB, u_dark, u_light;',
    'uniform vec2 u_ruv;',
    'uniform vec2 u_bx;',
    'uniform float u_cw;',
    'varying vec2 v_uv;',
    'varying float v_phi;',
    'varying float v_face;',
    'void main(){',
    /* the back of the sheet is one flat paper tone: no sheen, no gradient */
    '  vec3 paper = v_face > 0.5 ? mix(u_paperA, u_paperB, v_uv.x) : u_paperA;',
    '  float front = u_hasTex * v_face;',
    '  vec3 col = mix(paper, texture2D(u_tex, v_uv).rgb, front);',
    /* the blank back carries the reference's soft shade: bright at the free
       edge, a little deeper toward the fold, no hard band anywhere */
    '  if (v_face < 0.5) {',
    '    float d = clamp(v_uv.x, 0.0, 1.0);',
    '    float sh = 1.0 - 0.26 * smoothstep(0.0, 0.52, d);',
    '    col = col * sh;',
    '  }',
    '  float v = v_uv.y, g;',
    '  if (v < 0.15) g = mix(0.55, 0.09, v / 0.15);',
    '  else if (v < 0.33) g = mix(0.09, -0.92, (v - 0.15) / 0.18);',
    '  else if (v < 0.62) g = -0.92;',
    '  else if (v < 0.85) g = mix(-0.92, 0.09, (v - 0.62) / 0.23);',
    '  else g = mix(0.09, 0.55, (v - 0.85) / 0.15);',
    /* the vertical shading belongs to the bend only: the flat parts of the
       sheet show the page as printed */
    '  col = mix(col, g > 0.0 ? u_dark : u_light, abs(g) * step(0.001, v_phi) * v_face);',
    /* light on the cylinder: the normal turns with the bend, so the value
       travels across the roll instead of clamping to one flat tone */
    '  if (v_phi > 0.0 && v_face > 0.5) {',
    '    float u = clamp((gl_FragCoord.x / u_cw - u_bx.x) / max(0.0001, u_bx.y - u_bx.x), 0.0, 1.0);',
    '    float lam = (0.55 + 0.45 * smoothstep(0.0, 0.75, u)) * (1.0 - 0.50 * smoothstep(0.92, 1.0, u));',
    '    col = mix(col, u_light, 0.55 * lam);',
    '    col = mix(col, u_dark, 0.30 * pow(1.0 - lam, 2.0));',
    /* free corner of the sheet, rounded off at both ends of the roll edge */
    '    float ru = u_ruv.x, rv = u_ruv.y;',
    '    vec2 qt = vec2((v_uv.x - (1.0 - ru)) / ru, (v_uv.y - rv) / rv);',
    '    if (qt.x > 0.0 && qt.y < 0.0 && length(qt) > 1.0) discard;',
    '    vec2 qb = vec2((v_uv.x - (1.0 - ru)) / ru, (v_uv.y - (1.0 - rv)) / rv);',
    '    if (qb.x > 0.0 && qb.y > 0.0 && length(qb) > 1.0) discard;',
    '  }',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  var SVERT = [
    'attribute vec2 a_p;',
    'uniform vec2 u_book;',
    'varying float v_u;',
    'varying float v_y;',
    'void main(){',
    '  v_u = a_p.x; v_y = a_p.y;',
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
    '  float a = u < 0.25 ? mix(u_stops.x, u_stops.y, u / 0.25)',
    '          : u < 0.5 ? mix(u_stops.y, u_stops.z, (u - 0.25) / 0.25)',
    '          : u < 0.75 ? mix(u_stops.z, u_stops.w, (u - 0.5) / 0.25)',
    '          : mix(u_stops.w, 0.0, (u - 0.75) / 0.25);',
    '  gl_FragColor = vec4(u_col, a * u_a);',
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
    this.a = {
      pos: this.gl.getAttribLocation(this.prog, 'a_pos'),
      srf: this.gl.getAttribLocation(this.prog, 'a_srf'),
      phi: this.gl.getAttribLocation(this.prog, 'a_phi'),
      face: this.gl.getAttribLocation(this.prog, 'a_face')
    };
    this.u = {};
    ['u_book', 'u_left', 'u_rot', 'u_D', 'u_size', 'u_tex', 'u_hasTex', 'u_paperA', 'u_paperB', 'u_dark', 'u_light', 'u_back'].forEach(function (n) { this.u[n] = this.gl.getUniformLocation(this.prog, n); }, this);
    this.sa = { p: this.gl.getAttribLocation(this.sprog, 'a_p') };
    this.su = {};
    ['u_book', 'u_rect', 'u_a', 'u_col', 'u_stops'].forEach(function (n) { this.su[n] = this.gl.getUniformLocation(this.sprog, n); }, this);
    this.texCache = {};
    this.texList = [];
    this.buf = this.gl.createBuffer();
    this.sbuf = this.gl.createBuffer();
    this.M = 72;
    this.mesh = new Float32Array(this.M * 36 + 36);
    this.sverts = new Float32Array(12);
    this.gl.disable(this.gl.DEPTH_TEST);
    this.gl.enable(this.gl.BLEND);
    this.gl.blendFunc(this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA);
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
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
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
    if (dir > 0) {
      var cur = this.visible(this.page), nxt = this.visible(this.step(1));
      if (!this.spread) {
        /* left of the fold the page being turned is still flat on the book;
           right of it the page underneath is already showing, as in the
           reference, where the page under is visible from the first frame */
        var xe = pw * (1 - Math.pow(t, 1.6));
        this.setSrc(this.underImgs[0], this.srcOf(cur[0]), 0);
        this.setSrc(this.underImgs[1], this.srcOf(nxt[0]), 0);
        this.underImgs[0].style.clipPath = 'inset(0 ' + Math.max(0, pw - xe).toFixed(1) + 'px 0 0)';
        this.underImgs[1].style.clipPath = 'inset(0 0 0 ' + Math.max(0, xe).toFixed(1) + 'px)';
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

    /* the sheet peels off the book the way paper does: the free edge lifts,
       wraps a roll that is fat mid-turn and closes to nothing at both ends,
       and the part already over lies flat on the left carrying the next
       page on its back. Nothing of it stays flat on the right, so the turn
       reaches the fold instead of sliding a band across the page. */
    /* the fold holds near the right for most of the turn and only sweeps
       left at the end, as it does in the reference */
    var f = pw * (1 - Math.pow(t, 1.6));  /* where the fold meets the book */
    /* measured off the reference recording (370x854, 29.97fps): the sheet's
       back shows a band that starts near a quarter of the page, widens to
       just over half at mid-turn and closes to nothing as the page lands */
    /* measured on the reference recording: the blank back starts near a
       tenth of the page, reaches about half by mid-turn, and closes to
       nothing as the page lands. Past mid-turn the fold itself is closer
       than that, so the fold is what limits the band. */
    var B = Math.min(0.42, 0.10 + 0.75 * t);
    var R = pw * 0.030;                   /* roll radius */
    var wrap = 2 * Math.PI * R;
    var Lf = B * pw + wrap;               /* turned length incl. the roll */
    /* the fold is not vertical: it leans more the further the turn goes,
       about 6 degrees at the start and 10 at mid-turn on a 390x707 page */
    var lean = pw * (0.18 + 0.14 * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 1.0));
    var M = this.M, i, k, row;
    var arr = this.mesh;
    var n = 0;
    var gx = [[], []], gz = [[], []], gp = [[], []], gf = [[], []], gu = [[], []];
    for (i = 0; i <= M; i++) {
      var u = pw * i / M;
      for (row = 0; row < 2; row++) {
        var y = row ? h : 0;
        var fy = f + lean * (y / h - 0.5);
        if (fy < 0) fy = 0; if (fy > pw) fy = pw;
        var X, Z, phi = 0, face = 1, px = u;
        if (u <= fy) {
          /* still flat on the book, its face up */
          X = u; Z = 0;
        } else {
          var q = ((u - fy) / Math.max(1, pw - fy)) * Lf;
          if (q <= wrap) {
            /* climbing the roll at the fold */
            phi = q / R;
            X = fy + R * Math.sin(phi);
            Z = R * (1 - Math.cos(phi));
            face = phi < Math.PI ? 1 : 0;
            if (face < 0.5) px = pw - u;
          } else {
            /* over the fold and flat again, blank back up */
            X = fy - (q - wrap); Z = 2.5; face = 0; px = pw - u;
          }
        }
        gx[row].push(X); gz[row].push(Z); gp[row].push(phi); gf[row].push(face); gu[row].push(px);
      }
    }
    var maxX = 0;
    for (i = 0; i < M; i++) {
      var quad = [[i, 0], [i + 1, 0], [i + 1, 1], [i, 0], [i + 1, 1], [i, 1]];
      for (k = 0; k < 6; k++) {
        var c = quad[k][0], rw = quad[k][1];
        arr[n++] = gu[rw][c];
        arr[n++] = rw ? h : 0;
        arr[n++] = gx[rw][c];
        arr[n++] = gz[rw][c];
        arr[n++] = gp[rw][c];
        arr[n++] = gf[rw][c];
      }
      if (gx[0][i + 1] > maxX) maxX = gx[0][i + 1];
    }
    this._edgeX = maxX;
    var tilt = (this.tilt || 0) * Math.sin(Math.PI * t);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    this.shadows(sheetLeft, f, t);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr.subarray(0, n), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.a.pos);
    gl.vertexAttribPointer(this.a.pos, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(this.a.srf);
    gl.vertexAttribPointer(this.a.srf, 2, gl.FLOAT, false, 24, 8);
    gl.enableVertexAttribArray(this.a.phi);
    gl.vertexAttribPointer(this.a.phi, 1, gl.FLOAT, false, 24, 16);
    gl.enableVertexAttribArray(this.a.face);
    gl.vertexAttribPointer(this.a.face, 1, gl.FLOAT, false, 24, 20);
    gl.uniform2f(this.u.u_book, this.W, h);
    gl.uniform1f(this.u.u_left, sheetLeft);
    gl.uniform1f(this.u.u_rot, tilt);
    gl.uniform1f(this.u.u_D, 900);
    gl.uniform2f(this.u.u_size, pw, h);
    gl.uniform3f(this.u.u_paperA, 0.998, 0.997, 0.994);
    gl.uniform3f(this.u.u_paperB, 0.988, 0.987, 0.981);
    gl.uniform3f(this.u.u_dark, 0.078, 0.102, 0.078);
    gl.uniform3f(this.u.u_light, 1.0, 0.992, 0.969);
    var rr = Math.max(6, pw * 0.045);
    gl.uniform2f(this.u.u_ruv, rr / pw, rr / h);
    var cw = this.canvas.width, sc = cw / this.W;
    gl.uniform2f(this.u.u_bx, (sheetLeft + f - R) * sc, (sheetLeft + f + R) * sc);
    gl.uniform1f(this.u.u_cw, cw);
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
    void self;
  };

  /* the same three shadow bands turn.js paints with gradients */
  GL.prototype.shadows = function (left, f, t) {
    var gl = this.gl, W = this.W, pw = this.pw;
    var mid = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
    gl.useProgram(this.sprog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf);
    gl.enableVertexAttribArray(this.sa.p);
    gl.vertexAttribPointer(this.sa.p, 2, gl.FLOAT, false, 8, 0);
    gl.uniform2f(this.su.u_book, W, this.ph);
    gl.uniform3f(this.su.u_col, 0.078, 0.102, 0.078);
    var band = function (x, w, alpha, stops) {
      if (alpha <= 0.002) return;
      var x0 = (x / W) * 2 - 1, x1 = ((x + w) / W) * 2 - 1;
      var d = new Float32Array([x0, -1, x1, -1, x1, 1, x0, -1, x1, 1, x0, 1]);
      gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
      gl.uniform4f(this.su.u_rect, x / W, w / W, 0, 0);
      gl.uniform1f(this.su.u_a, alpha);
      gl.uniform4f(this.su.u_stops, stops[0], stops[1], stops[2], stops[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }.bind(this);
    /* the shadow is cast by the roll at the fold and travels with it */
    var reach = Math.max(40, (pw - f) * 0.62);
    /* the sheet's back is flat paper, so no shadow may fall on it: every
       band starts at the fold and reaches right, onto the page underneath */
    band(left + f, Math.min(reach, pw - f), 0.24 * mid + 0.07, [0, 0.035, 0.16, 0.05]);
    band(left + f, Math.min(40, pw - f), 0.22 * mid + 0.05, [0.40, 0.26, 0.10, 0.02]);
    band(left + f, Math.min(pw - f, 70), 0.26 * Math.min(1, t * 2.6), [0.16, 0.12, 0.07, 0.03]);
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
      a.t = dir > 0 ? start + (1 - start) * e : start * (1 - e);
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
