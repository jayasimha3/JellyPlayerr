# Generates iris-icon-options.html (the Iris app icon color options page). Run from this folder: python iris-icon-options.py
import math

# Blade geometry. The play-shaped opening is an equilateral triangle centered on the
# origin; each blade runs along one edge, past the next vertex, out to a rim of radius 320
# and closes with a slightly bulging outer arc.
def blade_path(tri_r):
    R = (tri_r, 0.0)
    U = (tri_r * math.cos(math.radians(240)), tri_r * math.sin(math.radians(240)))
    D = (U[0], -U[1])
    rim = 320
    e1 = (U[0], math.sqrt(rim ** 2 - U[0] ** 2))
    d = (U[0] - R[0], U[1] - R[1]); n = math.hypot(*d); u = (d[0] / n, d[1] / n)
    b = U[0] * u[0] + U[1] * u[1]; c = U[0] ** 2 + U[1] ** 2 - rim ** 2
    s = -b + math.sqrt(b * b - c)
    e3 = (U[0] + s * u[0], U[1] + s * u[1])
    return f"M{U[0]:.1f} {U[1]:.1f} L{e1[0]:.1f} {e1[1]:.1f} A300 300 0 0 1 {e3[0]:.1f} {e3[1]:.1f}Z"

OLD = blade_path(120)   # round 4-6 Iris
NEW_R = 215
NEW = blade_path(NEW_R)
# Rounded opening: the blades are cut by a rounded triangle whose straight edges sit
# 2 units past the blade edges, so the blades fill the sharp corners and the opening
# gets soft tips of radius ROUND / 2.
ROUND = 50
MASK_R = NEW_R - ROUND + 4

def tri(r):
    ux, uy = -r / 2, r * math.sqrt(3) / 2
    return f"M{r:.1f} 0 L{ux:.1f} {-uy:.1f} L{ux:.1f} {uy:.1f}Z"

VARIANTS = [
    ("soft", "Soft", "The round-4 palette", "Peach, lavender and rose. The original Iris colors with the larger opening.",
     [("#ffe7d4", "#eda783"), ("#e3dbf3", "#a99bd2"), ("#f8d5d3", "#dc9aa2")], "#ffffff"),
    ("app", "App theme", "Editorial Cinema", "The app's own colors: amber accent #d7a765, cream text #f3ede6 and the warm charcoal surfaces. The cream separators match the app's text color.",
     [("#f0cf98", "#c9944f"), ("#ffffff", "#e3d6c4"), ("#5a4d43", "#241f1c")], "#f3ede6"),
    ("app2", "App theme II", "Amber + two charcoals", "App theme with the cream blade swapped for a light charcoal: amber, light charcoal and the app's deep charcoal, with cream separators.",
     [("#f0cf98", "#c9944f"), ("#9a8c80", "#5f544b"), ("#4f443c", "#1f1a17")], "#f3ede6"),
    ("ember", "Ember", "Charcoal + amber play", "Three lighter charcoal blades around a solid play button in the app's amber accent #d7a765. The charcoal is lifted enough to stay visible on a dark taskbar.",
     [("#86786c", "#4a4039"), ("#9a8b7e", "#564b43"), ("#73665c", "#3d3530")], "#cbbba8"),
    ("ember2", "Ember II", "Higher contrast", "Ember with the three charcoals pushed further apart, from a light warm grey to a near-black, so each blade stands out from the next. The amber play button is the same.",
     [("#c4b6a7", "#8a7b6e"), ("#7d6f64", "#4b4139"), ("#3d3530", "#1a1614")], "#d9cab8"),
    ("amber", "Amber", "Tonal", "Three tints of the app's amber accent, light to deep. Warm and calm, and it matches the app without the dark blade.",
     [("#fde7c4", "#e9bd7c"), ("#f2d3a3", "#d29d55"), ("#dcb07a", "#a8763a")], "#fff8ec"),
    ("twilight", "Twilight", "Cool", "Sky, violet and orchid, taken from the app's own accent presets and softened. The coolest option.",
     [("#cfe3f4", "#6fa8d6"), ("#ddd5f3", "#9b87d4"), ("#f0d6f2", "#c285c9")], "#ffffff"),
    ("meadow", "Meadow", "Fresh", "Teal, sage and sand, from the Teal and Lime accent presets. Calm and natural.",
     [("#cdeee8", "#5bb8a8"), ("#e6efce", "#a3c15c"), ("#f6ead2", "#d9b98a")], "#ffffff"),
    ("jellyfin", "Jellyfin", "Brand gradient", "Jellyfin's brand gradient, purple #AA5CC3 to blue #00A4DC, spread across the three blades, with a violet-blue blend for the middle one. It ties the icon to the server it plays from.",
     [("#d29be3", "#aa5cc3"), ("#9aa0ec", "#6a74d6"), ("#62cdf2", "#00a4dc")], "#ffffff"),
    ("dusk", "Dusk", "Muted", "Dusk blue, mauve and peach. A quieter, grown-up take on the soft palette.",
     [("#d6e0ec", "#7f93ad"), ("#e4dcf0", "#a596d0"), ("#ffe2cf", "#ec9f80")], "#ffffff"),
]

PLAY = {'ember': ('#ecc488', '#d7a765', '#b8843f'), 'ember2': ('#f0ca8e', '#d7a765', '#b8843f')}
defs = [f'<path id="bladeOld" d="{OLD}"/>', f'<path id="bladeNew" d="{NEW}"/>']
for key, *_rest, cols, sep in VARIANTS:
    for i, (a, b) in enumerate(cols):
        defs.append(f'<linearGradient id="g-{key}-{i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient>')

defs.append(f'''<mask id="mHole" maskUnits="userSpaceOnUse" x="-600" y="-600" width="1200" height="1200">
      <rect x="-600" y="-600" width="1200" height="1200" fill="#fff"/>
      <path d="{tri(MASK_R)}" fill="#000" stroke="#000" stroke-width="{ROUND}" stroke-linejoin="round"/>
    </mask>''')

def iris_symbol(sym_id, blade, key, sep):
    new = blade == 'bladeNew'
    play = ''
    if key in PLAY and new:
        play = f'<path d="{tri(MASK_R + 7)}" fill="url(#g-{key}-play)" stroke="url(#g-{key}-play)" stroke-width="{ROUND}" stroke-linejoin="round"/>'
    mask = ' mask="url(#mHole)"' if new else ''
    return f'''<symbol id="{sym_id}" viewBox="112 112 800 800">
      <g filter="url(#fDrop)" transform="translate(512 512) scale(1.08)">
        <g{mask} stroke="{sep}" stroke-opacity=".9" stroke-width="6" stroke-linejoin="round">
          <use href="#{blade}" fill="url(#g-{key}-0)" filter="url(#fSoft)"/>
          <use href="#{blade}" fill="url(#g-{key}-1)" transform="rotate(120)" filter="url(#fSoft)"/>
          <use href="#{blade}" fill="url(#g-{key}-2)" transform="rotate(240)" filter="url(#fSoft)"/>
        </g>
        {play}
      </g>
    </symbol>'''

for k, (a, m, b) in PLAY.items():
    defs.append(f'<linearGradient id="g-{k}-play" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{a}"/><stop offset=".5" stop-color="{m}"/><stop offset="1" stop-color="{b}"/></linearGradient>')
syms = [iris_symbol("ic-old", "bladeOld", "soft", "#ffffff")]
syms += [iris_symbol(f"ic-{key}", "bladeNew", key, sep) for key, *_r, cols, sep in VARIANTS]

swatch = lambda cols: ''.join(f'<i style="background:linear-gradient(135deg,{a},{b})"></i>' for a, b in cols)
cards = ''.join(f'''
    <article class="card">
      <div class="hero">{{ICON:{key}:230}}</div>
      <div class="head"><h2>{name}</h2><span class="tag">{tag}</span></div>
      <div class="chips">{swatch(cols)}</div>
      <p>{desc}</p>
      <div class="ramp"><div class="on-white">{{RAMP:{key}}}</div><div class="on-black">{{RAMP:{key}}}</div></div>
      <div class="sizes"><span>16 · 24 · 32 · 48 px</span><span>white · black</span></div>
    </article>''' for key, name, tag, desc, cols, sep in VARIANTS)

def icon(key, size):
    return f'<svg width="{size}" height="{size}" viewBox="0 0 1024 1024" role="img" aria-label="Iris {key}"><use href="#ic-{key}"/></svg>'

def fill(html):
    import re
    html = re.sub(r'\{ICON:(\w+):(\d+)\}', lambda m: icon(m.group(1), m.group(2)), html)
    html = re.sub(r'\{RAMP:(\w+)\}', lambda m: ''.join(icon(m.group(1), s) for s in (16, 24, 32, 48)), html)
    return html

def bar(dark):
    a, b = ("#3b3b3b", "#4a4a4a") if dark else ("#cfcfcf", "#bdbdbd")
    sys = lambda c: f'<div class="tb sys"><i style="background:{c}"></i></div>'
    return sys(a) + sys(b) + ''.join(f'<div class="tb app">{icon(k, 24)}</div>' for k, *_ in VARIANTS) + sys(b) + sys(a)

page = f'''<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jellyplayerr Icon Concepts</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=IBM+Plex+Sans:wght@400;500&family=IBM+Plex+Mono:wght@400&display=swap">
<style>
  :root {{
    --bg: #f2eee9; --surface: #fbf9f6; --stage: linear-gradient(160deg, #f9f6f2, #e9e3db);
    --border: #ddd6cd; --text: #221f26; --muted: #625b62; --faint: #8f8790;
    --display: "Bricolage Grotesque", "Segoe UI", system-ui, sans-serif;
    --body: "IBM Plex Sans", "Segoe UI", system-ui, sans-serif;
    --mono: "IBM Plex Mono", Consolas, ui-monospace, monospace;
  }}
  @media (prefers-color-scheme: dark) {{
    :root:not([data-theme="light"]) {{
      color-scheme: dark;
      --bg: #121014; --surface: #1b181d; --stage: linear-gradient(160deg, #29242b, #18151a);
      --border: #2e2930; --text: #f2edf0; --muted: #a59ea6; --faint: #766f78;
    }}
  }}
  :root[data-theme="dark"] {{
    color-scheme: dark;
    --bg: #121014; --surface: #1b181d; --stage: linear-gradient(160deg, #29242b, #18151a);
    --border: #2e2930; --text: #f2edf0; --muted: #a59ea6; --faint: #766f78;
  }}
  html, body {{ background: var(--bg); color: var(--text); }}
  body {{ font-family: var(--body); font-size: 15px; line-height: 1.55; padding-inline: 20px; padding-block: 40px 72px; }}
  .wrap {{ max-width: 1120px; margin: 0 auto; display: flex; flex-direction: column; gap: 40px; }}
  header {{ display: flex; flex-direction: column; gap: 14px; }}
  .eyebrow {{ font-family: var(--mono); font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }}
  h1 {{ font-family: var(--display); font-weight: 700; font-size: clamp(32px, 5vw, 52px); line-height: 1.02; letter-spacing: -.02em; margin: 0; text-wrap: balance; }}
  .lede {{ max-width: 66ch; color: var(--muted); margin: 0; }}
  .lede strong {{ color: var(--text); font-weight: 500; }}
  h3 {{ font-family: var(--display); font-weight: 500; font-size: 22px; margin: 0; }}
  .compare {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 20px; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 20px; }}
  .compare figure {{ margin: 0; display: flex; flex-direction: column; gap: 10px; align-items: center; }}
  .compare .hero {{ width: 100%; }}
  .compare figcaption {{ font-family: var(--mono); font-size: 12px; color: var(--muted); text-align: center; }}
  .grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 20px; }}
  .card {{ background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 20px; display: flex; flex-direction: column; gap: 14px; }}
  .hero {{ display: grid; place-items: center; aspect-ratio: 1.3; max-width: 100%; border-radius: 10px; background: var(--stage); }}
  .hero svg {{ width: 66%; max-width: 230px; height: auto; }}
  .head {{ display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }}
  .head h2 {{ font-family: var(--display); font-weight: 700; font-size: 24px; letter-spacing: -.01em; margin: 0; }}
  .tag {{ font-family: var(--mono); font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: var(--faint); }}
  .chips {{ display: flex; gap: 6px; }}
  .chips i {{ width: 26px; height: 26px; border-radius: 7px; display: block; border: 1px solid rgba(0,0,0,.1); }}
  .card p {{ margin: 0; color: var(--muted); font-size: 14.5px; }}
  .ramp {{ display: flex; flex-direction: column; gap: 6px; }}
  .ramp > div {{ display: flex; align-items: flex-end; justify-content: space-around; gap: 10px; padding: 12px; border-radius: 8px; }}
  .ramp .on-white {{ background: #ffffff; border: 1px solid #e6e1da; }}
  .ramp .on-black {{ background: #0b0a0c; }}
  .ramp svg {{ display: block; }}
  .sizes {{ display: flex; justify-content: space-between; font-family: var(--mono); font-size: 11px; color: var(--faint); }}
  .bars {{ display: flex; flex-direction: column; gap: 12px; }}
  .bars p {{ margin: 0; color: var(--muted); max-width: 66ch; }}
  .taskbar {{ display: flex; align-items: center; justify-content: center; gap: 4px; padding: 6px 12px; border-radius: 10px; overflow-x: auto; }}
  .taskbar.dark {{ background: #1f1f1f; border: 1px solid #333; }}
  .taskbar.lightbar {{ background: #f3f3f3; border: 1px solid #d6d6d6; }}
  .tb {{ width: 40px; height: 40px; flex: none; display: grid; place-items: center; position: relative; }}
  .tb svg {{ width: 24px; height: 24px; }}
  .tb.app::after {{ content: ""; position: absolute; bottom: 1px; width: 6px; height: 3px; border-radius: 2px; background: #8a8a8a; }}
  .tb.sys i {{ width: 20px; height: 20px; border-radius: 5px; display: block; }}
  .tb-label {{ font-family: var(--mono); font-size: 11px; color: var(--faint); text-align: center; }}
  footer {{ color: var(--faint); font-size: 13px; border-top: 1px solid var(--border); padding-top: 16px; }}
</style>

<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <filter id="fDrop" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#3a2f45" flood-opacity=".22"/></filter>
    <filter id="fSoft" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="6" stdDeviation="9" flood-color="#3a2f45" flood-opacity=".25"/></filter>
    {"".join(defs)}
    {"".join(syms)}
  </defs>
</svg>

<div class="wrap">
  <header>
    <span class="eyebrow">Jellyplayerr · app icon · Iris refinement</span>
    <h1>Iris, refined</h1>
    <p class="lede">The play-shaped opening is <strong>wider again, with rounded tips</strong>, so it reads as a soft play button even at small sizes. The blades and the outline are otherwise unchanged. Below are <strong>ten color schemes</strong>: four built from the app's own Editorial Cinema colors, one from Jellyfin's brand gradient, and five soft palettes.</p>
  </header>

  <section class="compare" aria-label="Opening size before and after">
    <figure><div class="hero">{{ICON:old:230}}</div><figcaption>Before: round-4 opening</figcaption></figure>
    <figure><div class="hero">{{ICON:soft:230}}</div><figcaption>After: wider opening, rounded tips</figcaption></figure>
  </section>

  <h3>Color options</h3>
  <section class="grid">{cards}
  </section>

  <section class="bars">
    <h3>On the taskbar</h3>
    <p>All ten at 24&nbsp;px, the size Windows 11 draws taskbar icons at 100% scaling.</p>
    <div class="taskbar dark">{bar(True)}</div>
    <div class="taskbar lightbar">{bar(False)}</div>
    <div class="tb-label">Order: Soft · App theme · App theme II · Ember · Ember II · Amber · Twilight · Meadow · Jellyfin · Dusk</div>
  </section>

  <footer>Once you pick a color scheme, it gets exported as a clean source SVG and the full Tauri icon set (ico/icns/png).</footer>
</div>
'''
open('iris-icon-options.html', 'w', encoding='utf-8').write(fill(page))
print('ok')
