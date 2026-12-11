#!/usr/bin/env python3
"""Genera claro.css (modo claro) a partir de los estilos oscuros de la app. Correr desde la raíz: python3 worker/tools/claro.py
El modo oscuro no se toca. Si cambiás colores en la página, el panel, club.js o sg-store.js, volvé a correrlo."""
import re, colorsys, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
P = 'html[data-theme=light]'

def sources():
    for f in ('index.html', 'admin/index.html'):
        yield from re.findall(r'<style>(.*?)</style>', (root/f).read_text(), re.S)
    for f in ('club.js', 'sg-store.js'):
        for block in re.findall(r"(?:var css =|st\.textContent =)\s*(.*?);\s*\n", (root/f).read_text(), re.S):
            yield ''.join(re.findall(r"'((?:[^'\\\n]|\\.)*)'", block))

def rules(css):
    """(media, selector, cuerpo)"""
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    def walk(s, media):
        i = 0
        while True:
            j = s.find('{', i)
            if j < 0: return
            sel, d, k = s[i:j].strip(), 1, j + 1
            while d and k < len(s):
                d += {'{': 1, '}': -1}.get(s[k], 0); k += 1
            body, i = s[j+1:k-1], k
            if sel.startswith('@media'):
                if 'print' not in sel and 'reduced-motion' not in sel: yield from walk(body, sel)
            elif not sel.startswith('@'): yield media, sel, body
    yield from walk(css, None)

def split(s, sep):
    out, d, cur, q = [], 0, '', ''
    for c in s:
        if q: q = '' if c == q else q
        elif c in '"\'': q = c
        elif c == '(': d += 1
        elif c == ')': d -= 1
        if c == sep and not d and not q: out.append(cur); cur = ''
        else: cur += c
    return out + [cur]

COLOR = re.compile(r'#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)')

def parse(c):
    if c.startswith('#'):
        h = c[1:]
        if len(h) in (3, 4): h = ''.join(x*2 for x in h)
        r, g, b = (int(h[i:i+2], 16)/255 for i in (0, 2, 4))
        return r, g, b, int(h[6:8], 16)/255 if len(h) == 8 else 1
    n = [float(x) for x in re.findall(r'[\d.]+', c)]
    return n[0]/255, n[1]/255, n[2]/255, n[3] if len(n) > 3 else 1

def out(r, g, b, a=1):
    h = '#%02x%02x%02x' % tuple(round(max(0, min(1, x))*255) for x in (r, g, b))
    return h + ('%02x' % round(a*255) if a < 1 else '')

def hsl(h, s, l, a=1):
    return out(*colorsys.hls_to_rgb(h, l, s), a)

def convert(c, kind):
    r, g, b, a = parse(c)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    chroma = max(r, g, b) - min(r, g, b)
    if kind == 'shadow':
        return out(.33, .23, .13, round(a*.18, 3))
    if r == g == b == 1 and a < 1:                      # velos blancos -> velos oscuros
        return out(.24, .17, .10, a)
    if kind == 'bg':
        if max(r, g, b) == 0 or (l < .06 and .4 < a < .9): return out(.16, .11, .07, round(a*.6, 3))  # fondo de ventanas
        if l >= .45: return c                             # dorado y colores plenos
        if chroma > .35: return c if l > .4 else hsl(h, .55, .92, a)
        if chroma > .045:                                # tintes (dorado, verde, rojo)
            return hsl(h, .45, .935 if l < .2 else .90, a)
        if l < .068: new = '#f6f1ea'
        elif l < .125: new = '#fffdf9'
        elif l < .17: new = '#f7f2eb'
        else: new = '#eee7dd'
        return new + (c_alpha(a))
    if kind == 'border':
        if chroma > .2 and l > .4: return c
        if a < 1 and l > .45: return c
        return (hsl(h, .38, .78, a) if chroma > .045 else '#e2d8ca' + c_alpha(a))
    # texto
    if l < .3: return c                                   # texto oscuro sobre dorado
    if chroma > .2: return hsl(h, min(s, .62), .34, a)
    new_l = max(.11, min(.46, 1.04 - l))
    return hsl(30/360, .13, new_l, a)

def c_alpha(a):
    return '%02x' % round(a*255) if a < 1 else ''

VARS = {
    ':root': {'--ink': '#f6f1ea', '--surface': '#fffdf9', '--panel': '#ffffff', '--panel-2': '#f3ede4', '--stroke': '#e2d8ca', '--stroke-soft': '#ece4d9',
              '--gold': '#b0804a', '--gold-light': '#855726', '--white': '#201a14', '--muted': '#6d655c', '--bg': '#f6f1ea', '--panel2': '#f3ede4',
              '--line': '#e2d8ca', '--gold2': '#775022', '--text': '#201a14', '--dim': '#6d655c', '--red': '#a8362a', '--green': '#2c6e45'},
}

def decls(body):
    for d in split(body, ';'):
        if ':' not in d: continue
        prop, val = d.split(':', 1)
        prop, val = prop.strip(), val.strip()
        if prop == 'color': kind = 'text'
        elif prop.startswith('background'): kind = 'bg'
        elif prop.startswith('border') and 'radius' not in prop and 'collapse' not in prop: kind = 'border'
        elif prop.startswith('outline'): kind = 'border'
        elif prop == 'box-shadow': kind = 'shadow'
        elif prop in ('color-scheme', 'accent-color'): kind = None
        else: continue
        if prop == 'color-scheme': val = 'light'
        elif kind: val = COLOR.sub(lambda m: convert(m.group(0), kind), val)
        yield prop + ':' + val

def prefix(sel):
    res = []
    for s in split(sel, ','):
        s = s.strip()
        if s == ':root' or s == 'html': res.append(P)
        else: res.append(P + ' ' + s)
    return ','.join(res)

lines, media_open = [], None
for css in sources():
    for media, sel, body in rules(css):
        if sel == '.hero' and 'url(' in body: continue    # la portada se define a mano abajo
        ds = list(decls(body))
        if not ds: continue
        r = prefix(sel) + '{' + ';'.join(ds) + '}'
        lines.append(media + '{' + r + '}' if media else r)

VEIL = lambda a: 'rgba(246,241,234,%s)' % a
extra = [
    P + '{color-scheme:light;' + ';'.join(k + ':' + v for k, v in VARS[':root'].items()) + '}',
    f"{P} .hero:has(.hero-inner){{background-color:#f6f1ea;background-image:linear-gradient(90deg,#f6f1ea 3%,{VEIL('.98')} 22%,{VEIL('.84')} 42%,{VEIL('.2')} 68%,{VEIL('0')} 100%),linear-gradient(0deg,#f6f1ea 0%,{VEIL('0')} 22%),url('img/spa-hero.svg')}}",
    f"@media(max-width:740px){{{P} .hero:has(.hero-inner){{background-image:linear-gradient(90deg,{VEIL('.96')} 0%,{VEIL('.88')} 55%,{VEIL('.55')} 100%),linear-gradient(0deg,#f6f1ea,{VEIL('0')} 34%),url('img/spa-hero.svg')}}}}",
    f"{P} .hero::before{{background:none}}",
    f"{P} .button:not(.outline):not(.secondary):not(.alt):not(.ghost):not(.danger):hover{{color:#fff}}",
    # estilos escritos dentro de las etiquetas
    f'{P} body>div[style*="#2d241b"]{{background:#efe3d2!important;color:#6b4519!important}}',
    f'{P} [style*="color:#e8c39b"],{P} [style*="color:#c9b9a5"],{P} [style*="color:#f4f1ec"]{{color:#6b4519!important}}',
]
head = '/* Generado por worker/tools/claro.py: no editar a mano. */\n'
(root/'claro.css').write_text(head + '\n'.join(lines + extra) + '\n')
print(len(lines), 'reglas')
