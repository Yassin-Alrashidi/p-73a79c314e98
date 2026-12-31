# The turn: what to rebuild, and the numbers to hit

State at d020249 (live). The canvas renderer draws the turning sheet from
`GL.prototype.pose` in `assets/turn-gl.js`.

## What it does today
- Flat part `f = pw * (1 - t)`, then a bend of radius `R = max(42, .36*pw) * (1+.12t)`.
- Back face (paper) only exists where the bend passes 90 degrees.
- Tone from the bend angle clamps at 0.80, so the back face is one flat value.
- Paper colour is a flat two-stop gradient across the sheet, no angle term.
- Free edge is a straight cut; no corner geometry.
- Shadows are three fixed bands at `left + edgeX - 10 / - 56` and `- .35*pw`.

## Measured, mid-height scanline, sheet width as % of page width
Mine (posed exactly, page 4 -> 5):
t=0.17 2.1% | t=0.39 17.7% | t=0.67 38.1% | t=0.86 50.0% | t=0.97 60.6%

Reference frames (/tmp/refcurl/f020..f085, page ~584px wide):
f020 2.2% | f035 13.0% | f050 26.2% | f070 28.4% | f085 42.1%

CAVEAT: the reference frame index is not a known fraction of its turn, so match
by geometry (flat share and roll width), not by index.

## What to build
1. Roll, not bend: the sheet winds onto a cylinder whose radius grows with t
   (`R(t) = R0 + k*t`), the contact line moving `x = pw*(1-t)`. The flat part
   left of the roll must be a small share; the roll must carry most of the sheet.
2. Light from the cylinder normal: value = f(normal . lightdir), with the normal
   derived from the bend angle per fragment. No clamping to a constant.
3. Paper colour carries the same angle term as the texture, so the back face
   reads as curved even where there is no print.
4. Rounded free corner: discard outside a radius `r` at the two corners of the
   free edge (u = 0 or 1 depending on direction), r ~ 3% of page width.
5. Shadow cast by the roll onto the page beneath, anchored to the contact line
   and moving with it; no fixed side bands.
6. Keep `flippingTime` (650ms) and the flick physics untouched.

## Test loop
- `/workspace/test/band.mjs` poses exact t values and captures.
- `/workspace/test/realturn.mjs` slows the turn 6x to capture real frames.
- Compare at matched geometry against `/tmp/refcurl/f0NN.jpg`.
