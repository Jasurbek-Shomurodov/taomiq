import re, json, sys
txt = open(sys.argv[1]).read()
pages = re.split(r'=====PAGE (\d+)\n', txt)[1:]
pages = {int(pages[i]): pages[i+1] for i in range(0, len(pages), 2)}
LEVELS = [('balance',k) for k in (1200,1500,1800,2200,2500,3000)] + [('protein',k) for k in (1200,1500,1800,2000,2500,3000,3500)]
SLOT = {'ЗАВТРАК':'breakfast','ОБЕД':'lunch','УЖИН':'dinner','САЛАТ':'snack1','ДЕСЕРТ':'snack2'}
NUM = r'(?:–|\d+(?:,\d+)?)'
row_re = re.compile(r'^(.+?) ((?:' + NUM + r' ){12}' + NUM + r')$')
def nums(s): return [None if t=='–' else float(t.replace(',','.')) for t in s.split()]
SKIP_PREFIX = ('ккал / день','Продукты, г')
def parse_rows(lines):
    out=[]
    for l in lines:
        m=row_re.match(l.strip())
        if m: out.append((m.group(1), nums(m.group(2))))
    return out
days=[]; dishes={}
for p in range(2,12):
    t=pages[p]; day=int(re.search(r'День (\d+)\n', t).group(1))
    body=t.split('ВСЕГО ЗА ДЕНЬ')[0]; tot=t.split('ВСЕГО ЗА ДЕНЬ')[1]
    blocks=re.split(r'^(ЗАВТРАК|ОБЕД|УЖИН|САЛАТ|ДЕСЕРТ) / (\S+) (.+)$', body, flags=re.M)
    meals=[]
    for i in range(1,len(blocks),4):
        mk,code,name,rest=blocks[i],blocks[i+1],blocks[i+2].strip(),blocks[i+3]
        rows=parse_rows(rest.split('\n'))
        lines=[(n,v) for n,v in rows if not n.startswith(('Выход','ккал на порцию'))]
        yld=[v for n,v in rows if n.startswith('Выход')]
        kc=[v for n,v in rows if n.startswith('ккал на порцию')]
        d=dishes.setdefault(code,{'code':code,'name':name,'levels':{}, 'days':[]})
        d['days'].append(day)
        for li,(prog,k) in enumerate(LEVELS):
            if any(v[li] is not None for n,v in lines):
                lv={'lines':{n:v[li] for n,v in lines if v[li] is not None},'yield':yld[0][li] if yld else None,'kcal':kc[0][li] if kc else None}
                key=f'{prog}{k}'
                if key in d['levels'] and d['levels'][key]!=lv: print('CONFLICT',code,key,file=sys.stderr)
                d['levels'][key]=lv
        meals.append({'slot':SLOT[mk],'code':code})
    trows=parse_rows(tot.split('\n'))
    days.append({'day':day,'meals':meals,'totals':{n:v for n,v in trows}})
# reserves
reserve={}
for p in range(14,34):
    t=pages[p]
    parts=re.split(r'^(\S+-\d+) / (.+?) ЗАКЛАДКА НЕТТО$', t, flags=re.M)
    for i in range(1,len(parts),3):
        code,name,rest=parts[i],parts[i+1].strip(),parts[i+2]
        rows=parse_rows(rest.split('\n'))
        lines=[(n,v) for n,v in rows if not re.match(r'^(Выход|Энергия|Белки|Жиры|Углеводы|Клетчатка)',n)]
        meta={n.split(',')[0]:v for n,v in rows if re.match(r'^(Выход|Энергия|Белки|Жиры|Углеводы|Клетчатка)',n)}
        txtlines=[l for l in rest.split('\n') if l and not row_re.match(l) and not l.startswith(SKIP_PREFIX) and 'К содержанию' not in l]
        allergen=[l for l in txtlines if l.startswith('Аллергены')]
        method=[l for l in txtlines if not l.startswith('Аллергены')]
        d={'code':code,'name':name,'levels':{}, 'method':' '.join(method), 'allergens':allergen}
        for li,(prog,k) in enumerate(LEVELS):
            if any(v[li] is not None for n,v in lines):
                d['levels'][f'{prog}{k}']={'lines':{n:v[li] for n,v in lines if v[li] is not None},'yield':meta.get('Выход',[None]*13)[li],'kcal':meta.get('Энергия',[None]*13)[li]}
        reserve[code]=d
json.dump({'days':days,'dishes':dishes,'reserve':reserve},open(sys.argv[2],'w'),ensure_ascii=False,indent=1)
print(len(days),'days',len(dishes),'cycle dishes',len(reserve),'reserve')
ings=set()
for d in list(dishes.values())+list(reserve.values()):
    for lv in d['levels'].values(): ings|=set(lv['lines'])
print(len(ings),'ingredients'); print(sorted(ings))
nvar=sum(len(d['levels']) for d in dishes.values()); print('cycle dish-level recipes',nvar)
for d in dishes.values(): print(d['code'],d['name'],d['days'],len(d['levels']))
