import base64, json, pathlib
SRC = pathlib.Path('/home/claude/gpt_src/iklima-travel/public/assets')
OUT = pathlib.Path('/home/claude/site2')

def svg(name):
    return 'data:image/svg+xml;base64,' + base64.b64encode((SRC / f'{name}.svg').read_bytes()).decode()

FB = {k: svg(k) for k in ['hero', 'uae', 'egypt', 'maldives', 'turkey', 'vietnam', 'bali', 'cruise', 'custom']}
MARK = open('/home/claude/site/mark.jpg.b64').read()

def un(pid, w=900):
    return f'https://images.unsplash.com/{pid}?auto=format&fit=crop&w={w}&q=72'

PH = {
    'hero': un('photo-1758717152007-6a2eb7299409', 1400),
    'uae': un('photo-1512453979798-5ea266f8880c'),
    'rak': un('photo-1784285571900-fdd73d3c161a'),
    'egypt': un('photo-1649103156470-7a818c99c744'),
    'maldives': un('photo-1697898109604-e06e88b15271'),
    'turkey': un('photo-1672593657366-8219c888c243'),
    'thai': un('photo-1551418843-01c6b62e864d'),
    'vietnam': un('photo-1732243395944-cb3ff9311091'),
    'bali': un('photo-1577717903315-1691ae25ab3f'),
    'cruise': un('photo-1599640842225-85d111c60e6b'),
    'baku': un('photo-1596306499300-0b7b1689b9f6'),
}

tpl = (OUT / 'template.html').read_text()
html = (tpl.replace('__MARK__', MARK)
           .replace('__PH__', json.dumps(PH))
           .replace('__FB__', json.dumps(FB))
           .replace('__HERO__', PH['hero'])
           .replace('__HEROFB__', FB['hero']))
(OUT / 'index.html').write_text(html)
print(len(html))
