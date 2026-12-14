"""Build payload.json for public.import_kitchen_menu (migration 0051) from the parsed PDF (menu.json, from parse.py)
and the PDF text (for its own per-100 g table, pages 34-35). usage: build_payload.py menu.json pdf.txt payload.json"""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from mapping import MAP, DISH_FIX
menu = json.load(open(sys.argv[1])); txt = open(sys.argv[2]).read(); out = sys.argv[3]
comp = {}
for l in txt.split('\n'):
    m = re.match(r'^(.+?) (\d+(?:,\d+)?) (\d+(?:,\d+)?) (\d+(?:,\d+)?) (\d+(?:,\d+)?) (\d+(?:,\d+)?)$', l)
    if m: comp[m.group(1)] = [float(x.replace(',', '.')) for x in m.groups()[1:]]
comp['Разрыхлитель'] = [53, 0, 0, 28.1, 0.2]; comp['Сахар'] = [400, 0, 0, 100, 0]; comp['Цедра лимона'] = [47, 1.5, 0.3, 16, 10.6]
q = lambda s: "'" + str(s).replace("'", "''") + "'"
def lvkey(k): return ('balance' if k.startswith('balance') else 'protein', int(re.sub(r'\D', '', k)))
PIES = {
 'Д-01': dict(ru='Яблочный пирог', uz='Olmali pirog', en='Apple pie', batch=850, per100=(218.2, 5.9, 5.7, 35.8),
   lines=[('Яблоко без сердцевины',400),('Яйцо без скорлупы, сырое',200),('Мука пшеничная',200),('Йогурт натуральный 2,5%',80),('Сахар',90),('Масло растительное',25)],
   ing_ru='яблоко, яйцо, мука пшеничная, йогурт, сахар, растительное масло, разрыхлитель',
   ing_uz='olma, tuxum, bug‘doy uni, yogurt, shakar, o‘simlik yog‘i, qabartiruvchi kukun',
   ing_en='apple, egg, wheat flour, yoghurt, sugar, vegetable oil, baking powder',
   method='Смешать яйца с сахаром, йогуртом и маслом. Ввести муку с разрыхлителем (5 г на партию, в карте не учтён), добавить яблоки. Выпекать при 175 °C 35–45 минут. Остудить и взвесить без формы, резать по весу кусочка.'),
 'Д-02': dict(ru='Лимонный пирог', uz='Limonli pirog', en='Lemon pie', batch=870, per100=(327.8, 7.1, 13.2, 44.6),
   lines=[('Мука пшеничная',300),('Яйцо без скорлупы, сырое',170),('Йогурт натуральный 2,5%',220),('Сахар',140),('Масло растительное',90),('Сок лимона',65),('Цедра лимона',5)],
   ing_ru='мука пшеничная, яйцо, йогурт, сахар, растительное масло, лимонный сок, цедра лимона, разрыхлитель',
   ing_uz='bug‘doy uni, tuxum, yogurt, shakar, o‘simlik yog‘i, limon sharbati, limon po‘stlog‘i, qabartiruvchi kukun',
   ing_en='wheat flour, egg, yoghurt, sugar, vegetable oil, lemon juice, lemon zest, baking powder',
   method='Смешать яйца с сахаром, йогуртом и маслом, добавить сок и цедру. Ввести муку с разрыхлителем (10 г на партию, в карте не учтён). Выпекать при 175 °C 35–45 минут. Остудить и взвесить без формы, резать по весу кусочка.'),
}
def app_lines(pdf_lines):
    """PDF lines {name: grams} -> {(app name, unit): qty}, merged by app ingredient."""
    res = {}
    for n, g in pdf_lines.items():
        app, unit, f, _ = MAP[n]
        res[(app, unit)] = res.get((app, unit), 0) + g * f
    return res
def nutrition(pdf_lines, yld):
    k = p = f = c = 0
    for n, g in pdf_lines.items():
        x = comp[n]; k += x[0]*g/100; p += x[1]*g/100; f += x[2]*g/100; c += x[3]*g/100
    s = 100 / yld
    return round(k*s, 1), round(p*s, 1), round(f*s, 1), round(c*s, 1), round(k)
# ---- rows ----
copies, lines, menu_rows, codes, checks = [], [], [], {}, []
for code, d in menu['dishes'].items():
    if code.startswith('Д'): continue
    base = DISH_FIX.get(code, d['name'] if False else None)
    codes[code] = DISH_FIX.get(code)
for code, d in menu['dishes'].items():
    if code.startswith('Д'): continue
    for key, lv in d['levels'].items():
        prog, kcal = lvkey(key)
        lv['lines'].pop('ккал / день', None)
        k100, p100, f100, c100, kc = nutrition(lv['lines'], lv['yield'])
        if lv['kcal'] and abs(kc - lv['kcal']) > max(6, 0.02*lv['kcal']): checks.append(f'{code} {key}: PDF {lv["kcal"]} kcal, recalculated {kc}')
        copies.append((code, prog, kcal, int(lv['yield']), k100, p100, f100, c100))
        for i, ((app, unit), qty) in enumerate(sorted(app_lines(lv['lines']).items())):
            lines.append((code, prog, kcal, app, unit, round(qty, 3), i))
for day in menu['days']:
    for rep in range(3):
        cd = day['day'] + 10*rep
        for meal in day['meals']:
            d = menu['dishes'][meal['code']]
            for key, lv in d['levels'].items():
                prog, kcal = lvkey(key)
                w = int(lv['yield']) if not meal['code'].startswith('Д') else int(list(lv['lines'].values())[0])
                menu_rows.append((prog, kcal, cd, meal['slot'], meal['code'], w))
pie_lines = []
for code, p in PIES.items():
    for i, ((app, unit), qty) in enumerate(sorted(app_lines(dict(p['lines'])).items())):
        pie_lines.append((code, app, unit, round(qty, 3), i))
# names of base dishes by code
base_names = {code: DISH_FIX.get(code, None) for code in menu['dishes']}
import difflib
DB = json.load(open(os.path.join(os.path.dirname(__file__), 'app-dishes.json')))
def norm(s): return re.sub(r'^(салат из|салат) ', '', s.lower().replace('ё', 'е'))
for code, d in list(menu['dishes'].items()) + list(menu['reserve'].items()):
    if code.startswith('Д'): continue
    if code in DISH_FIX: base_names[code] = DISH_FIX[code]; continue
    nd = [norm(x) for x in DB]; b = difflib.get_close_matches(norm(d['name']), nd, n=1, cutoff=0.7)
    base_names[code] = DB[nd.index(b[0])] if b else None
unmatched = [c for c, n in base_names.items() if n is None and not c.startswith('Д')]
assert not unmatched, unmatched
# ---- SQL ----
V = lambda rows: ',\n'.join('(' + ','.join(q(x) if isinstance(x, str) else ('null' if x is None else str(x)) for x in r) + ')' for r in rows)
ING = sorted({(l[3], l[4]) for l in lines} | {(l[1], l[2]) for l in pie_lines})
ii = {k: i for i, k in enumerate(ING)}
LV = sorted({(c[1], c[2]) for c in copies} | {(r[0], r[1]) for r in menu_rows})
li = {k: i for i, k in enumerate(LV)}
num = lambda x: int(x) if float(x).is_integer() else x
by_copy = {}
for code, prog, kcal, app, unit, qty, sort in lines:
    by_copy.setdefault((code, prog, kcal), []).append([ii[(app, unit)], num(round(qty, 1) if unit != 'pcs' else round(qty, 3))])
payload = {
  'ings': [list(x) for x in ING], 'levels': [list(x) for x in LV],
  'codes': {k: v for k, v in sorted(base_names.items()) if v},
  'copies': [[c[0], li[(c[1], c[2])], c[3], num(c[4]), num(c[5]), num(c[6]), num(c[7]), by_copy[(c[0], c[1], c[2])]] for c in copies],
  'pies': [[x[0], ii[(x[1], x[2])], num(x[3])] for x in pie_lines],
  'menu': {},
}
for prog, kcal, cd, slot, code, w in menu_rows:
    if cd > 10: continue
    payload['menu'].setdefault(f'{cd}|{slot}|{code}', []).append([li[(prog, kcal)], w])
payload['menu'] = [k.split('|') + [v] for k, v in payload['menu'].items()]
payload['source'] = 'TAOMIQ_Kitchen.pdf'
payload['pie_dishes'] = [dict(code=c, ru=p['ru'], uz=p['uz'], en=p['en'], batch=p['batch'], k=p['per100'][0], p=p['per100'][1], f=p['per100'][2], c=p['per100'][3], ing_ru=p['ing_ru'], ing_uz=p['ing_uz'], ing_en=p['ing_en'], method=p['method']) for c, p in PIES.items()]
json.dump(payload, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'copies {len(copies)}, copy lines {len(lines)}, pie lines {len(pie_lines)}, menu rows {len(menu_rows)}')
print('kcal checks against the PDF:', len(checks) or 'all within 2 %'); print('\n'.join(checks[:20]))
