#!/usr/bin/env python3
# Builds the Potela Zone menu book pages as HTML, one file per page.
import json, os, html

OUT = os.path.dirname(os.path.abspath(__file__))
FONTS = "../fonts"

THEME = os.environ.get('PZ_THEME', 'main')
PALETTES = {
    'main': dict(ink='#14140F', cream='#FBF7EE', rule='rgba(20,20,15,.40)', grain='.07', framew='1.5px', outer='rgba(20,20,15,.9)'),
    'deep': dict(ink='#0A0A07', cream='#F3EBD9', rule='rgba(10,10,7,.55)', grain='.085', framew='2.5px', outer='rgba(10,10,7,.95)'),
    'warm': dict(ink='#2E2A20', cream='#FEF8EA', rule='rgba(46,42,32,.28)', grain='.03', framew='1px', outer='rgba(46,42,32,.75)'),
}
PAL = PALETTES[THEME]
INK = PAL['ink']

GREEN = "#2F6B4F"
GREEN_D = "#255A41"
CREAM = "#FBF7EE"
ORANGE = "#E08A2E"
RED = "#D8324A"

def esc(s): return html.escape(s)

def rows(items):
    out = []
    for it in items:
        name = it["n"]
        sub = it.get("s")
        prices = it["p"]
        new = it.get("new")
        plist = prices if isinstance(prices, list) else [prices]
        heads = it.get("h")
        cells = []
        for i, p in enumerate(plist):
            head = f'<span class="ph">{esc(heads[i])}</span>' if heads else ''
            cells.append(f'<span class="pc">{head}<span class="pv"><i>LE.</i>{esc(p)}</span></span>')
        tag = '<span class="new">NEW</span>' if new else ''
        out.append(
            '<div class="row">'
            f'<div class="pr">{"".join(cells)}</div>'
            f'<div class="nm">{tag}{esc(name)}'
            + (f'<span class="sub">{esc(sub)}</span>' if sub else '')
            + '</div></div>')
    return "\n".join(out)

def section(ar, en, items, extra="", grow=True):
    cls = "sec" if grow else "sec auto"
    return (f'<section class="{cls}"><div class="pill"><span class="ar">{esc(ar)}</span>'
            f'<span class="en">{esc(en)}</span></div><div class="rows">{rows(items)}</div>{extra}</section>')

def page(title, body, cls="", footer=True, extra_css=""):
    global CREAMV, GRAIN, RULE, FRAMEW, OUTER, SPINE
    CREAMV = PAL['cream']
    SPINE = 'rgba(20,20,15,.07)' if THEME=='main' else ('rgba(10,10,7,.10)' if THEME=='deep' else 'rgba(46,42,32,.05)')
    GRAIN = PAL['grain']; RULE = PAL['rule']; FRAMEW = PAL['framew']; OUTER = PAL['outer']
    foot = ('<div class="foot"><span>POTELA ZONE</span><span class="pn"></span></div>') if footer else ''
    frame_div = '' if ('cover-page' in cls or 'back-page' in cls) else '<div class="frame"></div>'
    return f'''<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<style>
@font-face{{font-family:Baloo;src:url({FONTS}/BalooBhaijaan2[wght].ttf)}}
@font-face{{font-family:Archivo;src:url({FONTS}/Archivo[wght].ttf)}}
@font-face{{font-family:ArchivoBlack;src:url({FONTS}/ArchivoBlack-Regular.ttf)}}
@font-face{{font-family:Inter;src:url({FONTS}/Inter[opsz,wght].ttf)}}
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{width:1190px;height:1684px}}
body{{background:{CREAM};font-family:Baloo,sans-serif;-webkit-font-smoothing:antialiased}}
.sheet{{position:relative;width:1190px;height:1684px;padding:70px 76px 62px;display:flex;flex-direction:column;
  background:
    repeating-linear-gradient(45deg, rgba(47,107,79,.028) 0 2px, rgba(47,107,79,0) 2px 7px),
    {CREAM};}}
.frame{{position:absolute;inset:34px;border:2px solid {GREEN};border-radius:10px;pointer-events:none}}
.frame:after{{content:"";position:absolute;inset:9px;border:1px solid rgba(47,107,79,.42);border-radius:6px}}
.rule{{display:flex;gap:9px;justify-content:center;margin:2px 0 0}}
.rule i{{width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-top:12px solid {GREEN};display:block}}
.rule i:nth-child(2n){{border-top-color:{ORANGE}}}
.tri-top{{position:absolute;top:48px;left:0;right:0}}
.tri-bot{{position:absolute;bottom:48px;left:0;right:0}}

.sec{{flex:1;display:flex;flex-direction:column;justify-content:flex-start;margin-bottom:34px}}
.sec.auto{{flex:0 0 auto;margin-top:6px}}
.sec:last-of-type{{margin-bottom:0}}
.rows{{flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:26px}}
.pill{{display:flex;direction:ltr;align-items:center;justify-content:space-between;
  background:{GREEN};border-radius:54px;height:122px;padding:0 46px;margin-bottom:34px;
  box-shadow:0 2px 0 rgba(0,0,0,.06)}}
.pill .ar{{font-family:Baloo;font-weight:800;font-size:60px;color:#fff;line-height:1}}
.pill .en{{font-family:ArchivoBlack;font-size:38px;letter-spacing:1px;color:#fff;text-transform:uppercase}}

.row{{display:flex;direction:ltr;align-items:center;justify-content:space-between;
  padding:20px 6px 20px;border-bottom:1px dashed rgba(47,107,79,.28)}}
.row:last-child{{border-bottom:0}}
.pr{{display:flex;gap:18px;align-items:flex-start;padding-top:4px;min-width:210px}}
.pc{{display:flex;flex-direction:column;align-items:flex-start;gap:2px}}
.ph{{font-family:Baloo;font-weight:600;font-size:20px;color:#6C8474;line-height:1}}
.pv{{font-family:Inter;font-weight:700;font-size:39px;color:{GREEN};line-height:1.1;font-variant-numeric:tabular-nums}}
.pv i{{font-style:normal;font-size:22px;font-weight:700;margin-left:1px;color:{GREEN}}}
.nm{{flex:1;text-align:right;font-family:Baloo;font-weight:800;font-size:49px;color:#20342A;line-height:1.25;
  display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:12px}}
.sub{{display:block;width:100%;font-family:Baloo;font-weight:500;font-size:27px;color:#6C8474;line-height:1.5;margin-top:4px}}
.new{{font-family:Inter;font-weight:700;font-size:17px;letter-spacing:.5px;color:#fff;background:{RED};
  border-radius:12px 12px 12px 3px;padding:4px 9px 3px;line-height:1}}

.cover{{display:flex;flex-direction:column;align-items:center;height:100%;padding-top:212px}}
.cover .card{{width:952px;border-radius:26px;overflow:hidden;box-shadow:0 10px 30px rgba(32,52,42,.18)}}
.cover .card img{{display:block;width:100%}}
.cover .tag,.back .tag{{margin-top:0;font-family:Archivo;font-weight:600;font-size:26px;letter-spacing:6px;color:{INK};text-transform:uppercase;direction:ltr}}
.cover .ar-tag{{margin-top:10px;font-family:Baloo;font-weight:600;font-size:26px;color:#6C8474}}
.cover .phone{{margin-top:12px;font-family:Archivo;font-weight:600;font-size:26px;letter-spacing:3px;color:{GREEN};direction:ltr;unicode-bidi:isolate}}
.cover .bottom{{margin-top:auto;margin-bottom:132px;font-family:Archivo;font-weight:600;font-size:52px;letter-spacing:8px;color:{GREEN};direction:ltr;unicode-bidi:isolate}}

.back{{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;height:100%;padding-top:300px}}
.back .logo{{width:860px;border-radius:30px;overflow:hidden;box-shadow:0 8px 26px rgba(32,52,42,.16)}}
.back .logo img{{display:block;width:100%}}
.back .t{{font-family:ArchivoBlack;font-size:30px;letter-spacing:2px;color:{GREEN}}}

.sheet.cover-page,.sheet.back-page{{
  background:
    radial-gradient(130% 80% at 50% -6%, rgba(255,255,255,.16), rgba(255,255,255,0) 62%),
    linear-gradient(90deg, rgba(20,20,15,.085) 0, rgba(20,20,15,0) 62px),
    repeating-linear-gradient(45deg, rgba(47,107,79,.026) 0 2px, rgba(47,107,79,0) 2px 7px),
    {CREAMV}}}
.grain{{position:absolute;inset:0;pointer-events:none;opacity:{GRAIN};mix-blend-mode:multiply;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='180' height='180' filter='url(%23n)'/></svg>")}}
.cframe{{position:absolute;inset:32px;border:{FRAMEW} solid {OUTER};pointer-events:none}}
.cframe:after{{content:"";position:absolute;inset:11px;border:1px solid {RULE}}}
.spine{{position:absolute;top:0;bottom:0;width:110px;pointer-events:none}}
.spine.l{{left:0;background:linear-gradient(to right,{SPINE},transparent)}}
.spine.r{{right:0;background:linear-gradient(to left,{SPINE},transparent)}}
.corner{{position:absolute;width:30px;height:30px;pointer-events:none;border:0 solid {INK}}}
.corner.tl{{top:52px;left:52px;border-top-width:2px;border-left-width:2px}}
.corner.tr{{top:52px;right:52px;border-top-width:2px;border-right-width:2px}}
.corner.bl{{bottom:52px;left:52px;border-bottom-width:2px;border-left-width:2px}}
.corner.br{{bottom:52px;right:52px;border-bottom-width:2px;border-right-width:2px}}
.kick{{position:absolute;top:84px;left:0;right:0;text-align:center;font-family:Archivo;font-weight:600;
  font-size:19px;letter-spacing:10px;color:{INK};text-transform:uppercase;direction:ltr}}
.hair{{width:280px;height:1px;background:{INK};opacity:.4;margin:46px auto 20px}}
.caps{{font-family:Archivo;font-weight:600;font-size:23px;letter-spacing:6px;color:{INK};text-transform:uppercase;direction:ltr}}
.footline{{position:absolute;left:0;right:0;bottom:150px;text-align:center}}
.footline .fr{{width:130px;height:1px;background:{INK};opacity:.4;margin:0 auto 20px}}
.footline .ft{{font-family:Archivo;font-weight:600;font-size:19px;letter-spacing:7px;color:{INK};opacity:.85;text-transform:uppercase;direction:ltr}}

.foot{{position:absolute;bottom:56px;left:0;right:0;display:flex;justify-content:center;gap:14px;
  font-family:ArchivoBlack;font-size:15px;letter-spacing:2px;color:rgba(47,107,79,.55)}}
{extra_css}</style></head><body><div class="sheet {cls}">
{frame_div}
{body}
</div></body></html>'''

def rules():
    return '<div class="rule">' + '<i></i>'*13 + '</div>'

# ---------------- content ----------------
meals = [
 {"n":"وجبات استربس","s":"ري بلمنت + لومه + فرايز","p":["150","250","330"],"h":["3 قطع","6 قطع","9 قطع"]},
 {"n":"وجبات ناشفيل","s":"فرايز + كلو سلو","p":["170","270","350"],"h":["3 قطع","6 قطع","9 قطع"],"new":True},
 {"n":"تشيكن وينجز","s":"6 اجنحة + ماك + مشروب","p":"190"},
 {"n":"طاسة ناشفيل تشيكن","s":"قطع استربس ناشفيل وميكس جبن + 2 عيش بلدي","p":["80","160"],"h":["وسط","كبير"],"new":True},
 {"n":"طاسة سجق","s":"سجق بالفلفل الوان و بصل وميكس جبن + 2 عيش بلدي","p":["80","150"],"h":["وسط","كبير"],"new":True},
 {"n":"طاسة بسطرمه","s":"كريمي بسطرمه وميكس جبن + 2 عيش بلدي","p":["90","160"],"h":["وسط","كبير"],"new":True},
]
sandwich = [
 {"n":"فاير زون","s":"فرايز ناشفيل + كول سلو + خس + فلفل هالبينو / صوص فاير + شيدر + بطاطس","p":"160","new":True},
 {"n":"شيتوس تشيكن","s":"فرايز كريسبي + خس + شيدر + سموث شيز / خيار مخلل + صوص ناوزالد ابلند + بطاطس","p":"150"},
 {"n":"كلاسيك بيف","s":"اسمماش + خس + خيار مخلل / صوص تيكساس + شيدر","p":"170"},
 {"n":"كلاسيك تشيكن","s":"فرايز كريسبي + خس + خيار مخلل / صوص امود + شيدر + تركي مدخن + فرايز","p":"150"},
]
pasta = [
 {"n":"ماك اند تشيز","s":"مكرونة + صوص شيدر","p":"75"},
 {"n":"تشيزي زون","s":"ماك اند تشيز + بطاطس + فرايز استربس + صوص","p":"150"},
 {"n":"الفريدو","s":"مكرونة ببا + لحم + بصل + مشروم / وايت صوص + فرايز جبل","p":"130"},
 {"n":"بوتلد زون","s":"مكرونة فيتوتشيني + فرايز بتوابل الكاجن / وايت صوص + فلفل احمر","p":"160"},
 {"n":"ماك سجق","s":"ماك اند تشيز + سجق + فلفل الوان","p":"120","new":True},
]
dessert = [ {"n":"طاجن بطاطا","p":"35"} ]
wraps = [
 {"n":"ناشفيل راب","s":"ناشفيل + خس + شيدر / هالبينو + عيش سوري","p":"100","new":True},
 {"n":"كرسبي راب","s":"فرايز كريسبي + خس + شيدر / صوص باربيكيو + عيش سوري","p":"85"},
 {"n":"فاهيتا راب","s":"فرايز فاهيتا مشوية + فلفل الوان + بصل / شيدر + صوص باربيكيو + عيش سوري","p":"80"},
 {"n":"زنجر راب","s":"فرايز زنجر + بطاطس + خس + شيدر / صوص زنجر + عيش سوري","p":"90"},
 {"n":"فرايز راب","s":"بطاطس + كاتشب ومايونيز + عيش سوري","p":"40"},
 {"n":"فرايز موتزرايلد راب","s":"بطاطس + جبنة موتزرايلا / كاتشب ومايونيز + عيش سوري","p":"55"},
]
kumpir = [
 {"n":"كومبير كرسبي","s":"بطاطس مشوي +زبدة / ميكس ليزر + فرايز كرسبي","p":"100"},
 {"n":"كومبير ميكس تشيز","s":"بطاطس مشوي +زبدة + ميكس تشيز","p":"80"},
 {"n":"كومبير بوتيلد","s":"بطاطس مشوي +زبدة / ميكس ليزر + ميكس مدخن","p":"100"},
 {"n":"كومبير فاهيتا","s":"بطاطس مشوي +زبدة / ميكس ليزر + فرايز فاهيتا","p":"120"},
]
fries = [
 {"n":"فرايز صغير","p":"25"},
 {"n":"فرايز كبير","p":"40"},
 {"n":"فرايز شيدر","p":"75"},
 {"n":"كرسبي فرايز","p":"100"},
 {"n":"فرايز شيتوس","s":"فرايز كرسبي + استربس + صوص شيدر + شيتوس + صوص ليكساس","p":"120"},
]
fattah = [
 {"n":"ناشفيل فته","p":"130","new":True},
 {"n":"فاهيتا فته","p":"110"},
]
extras = [
 {"n":"هاليبينو","p":"15"},
 {"n":"كرسبي","p":"35"},
 {"n":"موتزرايلد","p":"20"},
 {"n":"شيتوس","p":"15"},
 {"n":"خيار مخلل","p":"10"},
 {"n":"شيدر صوص","p":"25"},
 {"n":"توميه","p":"10"},
 {"n":"وينجز","p":"70"},
 {"n":"كلوسلو","p":"20"},
 {"n":"صوص من اختيارك","s":"باربيكيو - سويت شيلي - رانش - تيكساس - ثاوزند ايلند","p":"10"},
]

pages = {
 "02_meals": page("meals", section("وجبات","Meals",meals), footer=False),
 "03_sandwich": page("sandwich", section("ساندوتش","Sandwich",sandwich), footer=False),
 "04_pasta": page("pasta", section("مكرونة","Pasta",pasta) + section("الحلو","Dessert",dessert, grow=False), footer=False),
 "05_wraps": page("wraps", section("راب","Wraps",wraps), footer=False),
 "06_kumpir": page("kumpir", section("كومبير","Kumpir",kumpir), footer=False),
 "07_fries": page("fries", section("بطاطس","Fries",fries) + section("فتة","Fattah",fattah, grow=False), footer=False),
 "08_extras": page("extras", section("اضافات","Extras",extras), footer=False),
}

# cover
cover = page("cover", '''
<div class="grain"></div>
<div class="spine l"></div>
<div class="cframe"></div>
<div class="corner tl"></div><div class="corner tr"></div><div class="corner bl"></div><div class="corner br"></div>
<div class="kick">Potela Zone</div>
<div class="cover">
  <div class="card"><img src="logo2-clean.png" alt=""></div>
  <div class="hair"></div>
  <div class="tag">Pasta &amp; Potatoes</div>
</div>
<div class="footline"><div class="fr"></div><div class="ft">Menu</div></div>''', cls="cover-page", footer=False)
pages["01_cover"] = cover

# back: reuse the brand card's logo area only
back = page("back", '''
<div class="grain"></div>
<div class="spine r"></div>
<div class="cframe"></div>
<div class="corner tl"></div><div class="corner tr"></div><div class="corner bl"></div><div class="corner br"></div>
<div class="kick">Potela Zone</div>
<div class="back">
  <div class="logo"><img src="logo2-clean.png" alt=""></div>
</div>
<div class="footline"><div class="fr"></div><div class="ft">Pasta &amp; Potatoes</div></div>''', cls="back-page", footer=False)
pages["09_back"] = back


# ---------------- photo pages ----------------
PHOTO_CSS = """
.ph{display:flex;flex-direction:column;height:100%}
.ph .lbl{font-family:ArchivoBlack;font-size:20px;letter-spacing:2.5px;color:#E08A2E;text-transform:uppercase;direction:ltr;text-align:left;margin-bottom:16px}
.ph .shot{width:100%;height:1224px;border-radius:10px;overflow:hidden;border:1px solid rgba(47,107,79,.30);background:#EDE6D6}
.ph .shot img{display:block;width:100%;height:100%;object-fit:cover;object-position:center 45%}
.ph .cap{margin-top:auto;padding-top:34px;border-top:1px solid rgba(47,107,79,.20);display:flex;flex-direction:column;gap:16px}
.ph .row1{display:flex;direction:ltr;align-items:baseline;justify-content:space-between}
.ph .nm{font-family:Baloo;font-weight:800;font-size:64px;color:#20342A;line-height:1.2;text-align:right}
.ph .price{font-family:Inter;font-weight:700;font-size:52px;color:#2F6B4F;font-variant-numeric:tabular-nums;white-space:nowrap;direction:ltr}
.ph .price i{font-style:normal;font-size:26px;margin-right:4px;letter-spacing:.5px}
.ph .ing{font-family:Baloo;font-weight:500;font-size:31px;color:#6C8474;line-height:1.55;text-align:right}
.ph .new{font-family:Inter;font-weight:700;font-size:19px;letter-spacing:.5px;color:#fff;background:#D8324A;border-radius:14px 14px 14px 4px;padding:5px 11px 4px;line-height:1;margin-right:14px;vertical-align:6px}
"""

def photo_page(img, name, ing, price, section_ar, section_en, new=False):
    tag = '<span class="new">NEW</span>' if new else ''
    body = f'''<div class="ph">
  <div class="lbl">{section_en} &middot; {section_ar}</div>
  <div class="shot"><img src="{img}" alt=""></div>
  <div class="cap">
    <div class="row1">
      <div class="price"><i>LE.</i>{price}</div>
      <div class="nm">{tag}{name}</div>
    </div>
    <div class="ing">{ing}</div>
  </div>
</div>'''
    return page("photo", body, cls="photo-page", footer=False, extra_css=PHOTO_CSS)

B = "file:///workspace/potela-flip/src/build/"
photo_pages = {
 "03_ph_strips": photo_page(B+"ph1.jpg", "وجبات استربس", "ري بلمنت + لومه + فرايز", "150 / 250 / 330", "وجبات", "Meals"),
 "04_ph_tasa": photo_page(B+"ph2.jpg", "طاسة ناشفيل تشيكن", "قطع استربس ناشفيل وميكس جبن + 2 عيش بلدي", "80 / 160", "وجبات", "Meals", True),
 "05_ph_sag": photo_page(B+"ph3.jpg", "طاسة سجق", "سجق بالفلفل الوان و بصل وميكس جبن + 2 عيش بلدي", "80 / 150", "وجبات", "Meals", True),
 "07_ph_fire": photo_page(B+"ph4.jpg", "فاير زون", "فرايز ناشفيل + كول سلو + خس + فلفل هالبينو / صوص فاير + شيدر + بطاطس", "160", "ساندوتش", "Sandwich", True),
 "08_ph_chitos": photo_page(B+"ph5.jpg", "شيتوس تشيكن", "فرايز كريسبي + خس + شيدر + سموث شيز / خيار مخلل + صوص ناوزالد ابلند + بطاطس", "150", "ساندوتش", "Sandwich"),
 "09_ph_classic": photo_page(B+"ph6.jpg", "كلاسيك تشيكن", "فرايز كريسبي + خس + خيار مخلل / صوص امود + شيدر + تركي مدخن + فرايز", "150", "ساندوتش", "Sandwich"),
 "12_ph_wrap": photo_page(B+"ph7.jpg", "ناشفيل راب", "ناشفيل + خس + شيدر / هالبينو + عيش سوري", "100", "راب", "Wraps", True),
 "13_ph_wrap2": photo_page(B+"ph8.jpg", "كرسبي راب", "فرايز كريسبي + خس + شيدر / صوص باربيكيو + عيش سوري", "85", "راب", "Wraps"),
 "15_ph_kumpir": photo_page(B+"ph10.jpg", "كومبير كرسبي", "بطاطس مشوي +زبدة / ميكس ليزر + فرايز كرسبي", "100", "كومبير", "Kumpir"),
 "16_ph_kumpir2": photo_page(B+"ph11.jpg", "كومبير بوتيلد", "بطاطس مشوي +زبدة / ميكس ليزر + ميكس مدخن", "100", "كومبير", "Kumpir"),
 "17_ph_kumpir3": photo_page(B+"ph12.jpg", "كومبير ميكس تشيز", "بطاطس مشوي +زبدة + ميكس تشيز", "80", "كومبير", "Kumpir"),
 "19_ph_fries": photo_page(B+"ph9.jpg", "فرايز شيتوس", "فرايز كرسبي + استربس + صوص شيدر + شيتوس + صوص ليكساس", "120", "بطاطس", "Fries"),
}
pages.update(photo_pages)

for name, doc in pages.items():
    with open(os.path.join(OUT, name + ".html"), "w") as f:
        f.write(doc)
print("wrote", len(pages), "pages")
