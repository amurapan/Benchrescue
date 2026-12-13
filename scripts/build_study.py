"""Build an offline, interactive explanation from validated synthetic results."""
from pathlib import Path
import json, hashlib

base = Path(__file__).resolve().parent.parent / 'docs' / 'evidence'
data = (base / 'outage-study.json').read_bytes()
check = json.loads((base / 'outage-cross-check.json').read_text())
report = json.loads(data)
assert hashlib.sha256(data).hexdigest() == check['sourceSHA256']
assert check['counts'] == report['summary']['counts']
mini = {'byEquipment': report['summary']['byEquipment'], 'rows': [
    [c['equipmentId'], c['day'], c['start'], c['end'], c['duration'], c['direct'], c['dependent'],
     c['outcome'], c['limited']['status'], c['flexible']['status'], c['flexible']['changes']]
    for c in report['cases']
], 'jobs': report['input']['jobs'], 'equipment': report['input']['equipment'], 'people': report['input']['operators']}
template = r"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BenchRescue · Which outages require a wider change?</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#13253f;background:white;font:16px/1.5 system-ui,-apple-system,sans-serif}
main{margin:auto;max-width:1150px;padding:28px 4vw 52px}header{display:flex;gap:16px;justify-content:space-between;flex-wrap:wrap;border-bottom:1px solid #d8e0ec;padding-bottom:16px}
header b{letter-spacing:-.025em;font-size:20px}header b:before{content:'';width:20px;height:16px;margin-right:11px;display:inline-block;background:repeating-linear-gradient(to bottom,#234dce 0,#234dce 4px,white 4px,white 6px)}
header span,.note,small,summary,p{color:#435672}h1,h2,p{margin:0 0 10px}h1,h2{line-height:1.12;letter-spacing:-.04em}
h1{font-size:clamp(28px,3.15vw,43px);margin-top:30px}h2{font-size:clamp(21px,2.2vw,29px)}p{max-width:86ch}
.result{font-size:18px;letter-spacing:-.01em;margin-bottom:25px}
nav,.key,.action{display:flex;gap:13px 22px;align-items:center;flex-wrap:wrap}
nav{margin:22px 0 19px}fieldset{display:flex;flex-wrap:wrap;gap:5px;padding:5px;border:1px solid #c0ccdf;border-radius:6px;min-width:0}
legend{font-size:13px;font-weight:600;padding:0 4px;color:#435672}
button{cursor:pointer;border:0;background:white;color:#183258;font:500 15px system-ui;padding:8px 15px;border-radius:3px;min-width:43px}
nav button[aria-pressed=true]{background:#142c4a;color:white}button:hover{box-shadow:0 0 0 2px #1b4ed3}
button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #444;outline-offset:3px}
.key{border-block:1px solid #d6dfeb;padding:14px 0;font-size:14px}
.key span{display:inline-flex;align-items:center;gap:7px}
i{font:600 16px monospace;width:23px;height:23px;border-radius:3px;display:inline-grid;place-items:center;font-style:normal}
.unaffected{background:#ecf0f6;color:#344766}
.direct-sufficient{background:#c3e6e0;color:#13594f}
.wider-change-required{background:#2c51c8;color:#fff}
.infeasible{background:repeating-linear-gradient(130deg,#ffe3cf 0,#ffe3cf 6px,#f5ccae 6px,#f5ccae 8px);color:#8b3210}
.inconclusive{background:#fff4d1;color:#5e4302}
.grid{overflow-x:auto;margin:17px 0 12px;padding:5px 8px 8px 5px}
.row{display:grid;min-width:max-content;grid-template-columns:180px repeat(var(--num),minmax(48px,1fr));gap:5px;align-items:center;margin-bottom:6px}
.row>*{scroll-margin-left:190px;text-align:center;font:500 13px ui-monospace,monospace}
.row strong:first-child{font:600 15px system-ui;text-align:left;position:sticky;left:0;background:#fff;z-index:1;padding-block:10px}
.row button{height:42px;padding:0;font-weight:600;font-size:18px}
.row button[aria-pressed=true]{outline:3px solid #102444;outline-offset:2px}
.row button[aria-pressed=true]:focus-visible{outline-color:#101c2e;box-shadow:0 0 0 6px #96c7ff}
.example{margin-left:auto;color:#204bbb;text-decoration:underline;text-underline-offset:4px}
#detail{background:#f4f7fb;padding:23px 27px;min-height:235px;border-left:4px solid #2951c8}
#detail p:first-child{font:500 15px ui-monospace,monospace;color:#385376}
#detail ul{padding-left:22px;margin-bottom:4px}#detail li{padding:.1em 0}
.action{margin-top:22px}
.test{display:inline-block;border-radius:4px;color:white;background:#224bc5;text-decoration:none;font-weight:500;padding:10px 17px;margin-top:16px}
.test:hover{background:#183688}a:focus-visible{outline:3px solid #112750}
#detail+p{margin-top:12px;font-size:14px}
header div{display:flex;flex-wrap:wrap;gap:20px}header a{font-size:15px}
@media(max-width:1010px){.grid{scroll-padding-inline-start:5px}.row strong:first-child{box-shadow:6px 0 0 white,7px 0 0 #d9e0ea}.row>*{scroll-margin-left:198px}}
@media(max-width:630px){.row>*{scroll-margin-left:125px}nav button{padding-inline:10px}.grid{padding-left:0}#detail{overflow-wrap:anywhere}}
a{color:#1a48b3;text-underline-offset:.2em}
details{border-top:1px solid #d7dfeb;padding-top:15px;margin-top:21px}summary{cursor:pointer;font-weight:600;margin-bottom:12px}
small{display:block;font-size:14px;margin-top:20px}strong b{color:#2247b5}
@media(max-width:630px){.row{grid-template-columns:113px repeat(var(--num),minmax(49px,1fr))}.row strong:first-child{font-size:13px}.key{gap:9px 15px}.example{margin:0}#detail{padding:19px 14px}nav{gap:12px}main{padding-inline:18px}.result{font-size:16px}}
</style>
</head><body><main>
<header><b>BenchRescue</b><div><span>Local experiment · One synthetic lab · 14–15 Dec 2026</span><a lang="ru" href="outage-study-ru.html">По-русски</a></div></header>
<h1>When does a second booking need to move?</h1>
<p class="result">Of <strong>78 outages</strong> that overlap a booking, <strong>56</strong> can be fixed by changing only the tests they block. <strong><b>14 require changing other work too.</b></strong> In the remaining <strong>8</strong>, no plan meets all required deadlines.</p>
<p>Choose a day and duration. Each cell is a possible outage start in lab time. Select one to see the two search results and the exact assignments.</p>
<nav aria-label="Choose an outage window">
<fieldset><legend>Day</legend><button data-day="2026-12-14">14 Dec</button><button data-day="2026-12-15">15 Dec</button></fieldset>
<fieldset><legend>Outage duration</legend><button data-dur="60">1 hour</button><button data-dur="120">2 hours</button><button data-dur="180">3 hours</button></fieldset>
<button class="example" id="reset">Show the video example</button>
</nav>
<div class="key" id="legend"></div>
<div class="grid" id="grid" role="group" aria-label="Outage starts by device"></div>
<section id="detail" aria-live="polite"></section>
<p>The offline sandbox loads the selected outage only. Choose <b>Find recovery options</b> to run both preferences again. Your edits disappear on reload.</p>
<details><summary>How the 234 windows were tested</summary>
<p>Each of three devices is available on both days from 09:00 to 17:00 in Asia/Almaty. A 30-minute start grid gives 15 one-hour, 13 two-hour and 11 three-hour windows per device and day. Every outage is evaluated separately against the same eight original bookings before the first shift. In 156 of 234 windows the outage misses every booking.</p>
<p>The restricted calculation can change the time, equipment and operator of every directly blocked test. It must keep all other assignments fixed. The second calculation can change any test. Both enforce the same required deadlines, availability, qualifications and dependencies, then prefer fewer changes.</p>
<p>The 468 calculations represent a single controlled test fixture. A separate Python subset enumeration checked feasibility and minimum change counts, including every one of the 438 returned plans. These results give no estimate of incident frequency or time saved at a real laboratory. Local BR issue keys correspond to the same tests as the Jira LAB example.</p>
</details>
<div class="action"><a href="outage-study.csv">All 234 cases · CSV</a><a href="outage-study.json">Inputs and results · JSON</a><a href="outage-cross-check.json">Independent check</a></div>
<small>Original synthetic campaign · Read-only results · No connection to Jira</small>
</main>
<script>
const data=__DATA__;
const $=s=>document.querySelector(s);
const names={'unaffected':['–','No overlap'],'direct-sufficient':['D','Only directly blocked work'],'wider-change-required':['+','Other work must change'],'infeasible':['×','No valid plan'],'inconclusive':['?','Incomplete search']};
const titles={'unaffected':'The original plan still works.','direct-sufficient':'Only directly blocked tests need to change.','wider-change-required':'Changing only the blocked tests fails.','infeasible':'Even the full schedule cannot meet every deadline.','inconclusive':'The search did not settle this case.'};
const tag=(parent,el,text,cls='')=>{const n=document.createElement(el);n.textContent=text;n.className=cls;parent.append(n);return n};
const getName=(arr,id)=>arr.find(r=>r.id===id).name;
const time=m=>{const hour=(Math.floor(m/60)+9)%24;return (m>=1440?'15':'14')+' Dec '+String(hour).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
let day='2026-12-14',duration=180,equipment='chamber-a',start='09:00';
for(const [k,v]of Object.entries(names)){
 if(k==='inconclusive'&&!data.rows.some(q=>q[7]===k))continue;
 const label=tag($('#legend'),'span','');tag(label,'i',v[0],k);label.append(v[1]);
}
function select(row){
 equipment=row[0];start=row[2];
 for(const btn of $('#grid').querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn.dataset.id===row[0]+row[2]));
 const detail=$('#detail');detail.replaceChildren();
 tag(detail,'p',getName(data.equipment,row[0])+' · '+row[1].slice(-2)+' Dec · '+row[2]+'–'+row[3]+' · UTC+05:00');
 tag(detail,'h2',titles[row[7]]);
 const jobs=a=>a.length?a.join(', '):'none';
 tag(detail,'p','Directly blocked — '+jobs(row[5])+'   /   Dependent — '+jobs(row[6]));
 if(row[7]==='infeasible')tag(detail,'p','Keep all other assignments fixed or allow changes across the lab. Both searches prove infeasibility on this time grid.');
 if(row[10].length){
   const list=tag(detail,'ul','');
   for(const a of row[10]){
     const job=data.jobs.find(j=>j.issueKey===a.test),b=job.baseline,parts=[];
     if(b.start!==a.start)parts.push(time(b.start)+' → '+time(a.start));
     if(b.equipmentId!==a.equipment)parts.push(getName(data.equipment,b.equipmentId)+' → '+getName(data.equipment,a.equipment));
     if(b.operatorId!==a.operator)parts.push(getName(data.people,b.operatorId)+' → '+getName(data.people,a.operator));
     tag(list,'li',a.test+' · '+job.summary+' · '+parts.join(' / '));
   }
 }
 tag(detail,'small','Restricted — '+row[8]+'   /   Full schedule — '+row[9]+(row[7]==='infeasible'?'':'   /   Changed bookings — '+row[10].length+' of 8'));
 const play=tag(detail,'a','Try this outage offline →','test');
 play.href='../BenchRescue-offline.html?case='+(data.rows.indexOf(row)+1);
 play.target='_blank';play.rel='noopener';
}
function draw(){
 const grid=$('#grid');grid.replaceChildren();
 document.querySelectorAll('[data-day]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===day)));
 document.querySelectorAll('[data-dur]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.dur===duration)));
 const subset=data.rows.filter(r=>r[1]===day&&r[4]===duration)
 const starts=Array.from(new Set(subset.map(r=>r[2])));
 grid.style.setProperty('--num',starts.length)
 const hdr=tag(grid,'div','','row');tag(hdr,'strong','Start time');for(const x of starts)tag(hdr,'span',x)
 for(const eq of data.equipment){
   const line=tag(grid,'div','','row');tag(line,'strong',eq.name);
   for(const r of subset.filter(t=>t[0]===eq.id)){
      const btn=tag(line,'button',names[r[7]][0],r[7]);btn.dataset.id=eq.id+r[2];
      btn.title=eq.name+', '+r[2]+' – '+r[3]+', '+names[r[7]][1];btn.setAttribute('aria-label',btn.title);btn.onclick=()=>select(r)
   }
 }
 select(subset.find(r=>r[0]===equipment&&r[2]===start)||subset.find(r=>r[0]===equipment)||subset[0]);
 const btn=grid.querySelector('[aria-pressed=true]');
 const sticky=grid.querySelector('strong').getBoundingClientRect().width;
 const shifted=btn.getBoundingClientRect().left-grid.getBoundingClientRect().left;
 if(shifted<sticky || shifted>grid.clientWidth-btn.offsetWidth) grid.scrollLeft+=shifted-sticky-9;
}
for(const b of document.querySelectorAll('[data-day]'))b.onclick=()=>{day=b.dataset.day;draw()};
for(const b of document.querySelectorAll('[data-dur]'))b.onclick=()=>{duration=+b.dataset.dur;draw()};
$('#reset').onclick=()=>{day='2026-12-14';duration=180;equipment='chamber-a';start='09:00';draw();$('#grid').scrollLeft=0};
draw()
</script></body></html>"""
assert check['counts'] == {'unaffected':156, 'direct-sufficient':56, 'wider-change-required':14, 'infeasible':8}
assert check['assignmentSetsChecked'] == 438
(base / 'outage-study.html').write_text(template.replace('__DATA__', json.dumps(mini, ensure_ascii=False).replace('</', '<\\/')))

# Keep technical labels and issue keys identical to the product in the Russian copy.
ru = template
words = [
    ('<html lang="en">', '<html lang="ru">'),
    ('Which outages require a wider change?', 'Когда одного переноса мало?'),
    ('<a lang="ru" href="outage-study-ru.html">По-русски</a>', '<a lang="en" href="outage-study.html">English</a>'),
    ('Local experiment · One synthetic lab · 14–15 Dec 2026', 'Учебное расписание · 14–15 декабря 2026'),
    ('When does a second booking need to move?', 'Когда придётся изменить и другие брони?'),
    ('Of <strong>78 outages</strong> that overlap a booking, <strong>56</strong> can be fixed by changing only the tests they block. <strong><b>14 require changing other work too.</b></strong> In the remaining <strong>8</strong>, no plan meets all required deadlines.',
     'Из 234 отказов <strong>78</strong> затронули хотя бы одну бронь. В <strong>56</strong> случаях хватило изменений прямо затронутых испытаний. <strong><b>Ещё в 14 пришлось изменить и другие брони.</b></strong> В оставшихся <strong>8</strong> сохранить все сроки невозможно.'),
    ('Choose a day and duration. Each cell is a possible outage start in lab time. Select one to see the two search results and the exact assignments.', 'Выбери день и длительность простоя. Нажми на ячейку со временем начала, чтобы сравнить два расчёта и увидеть переносы. Время указано по Астане.'),
    ('Choose an outage window', 'Выбор времени отказа'), ('>Day<', '>День<'), ('>14 Dec<', '>14 дек<'), ('>15 Dec<', '>15 дек<'),
    ('Outage duration', 'Длительность простоя'), ('1 hour<','1 час<'), ('2 hours<','2 часа<'), ('3 hours<','3 часа<'), ('Show the video example','Пример из ролика'),
    ('Outage starts by device','Время поломки по оборудованию'), ('Start time','Начало'),
    ('The offline sandbox loads the selected outage only. Choose <b>Find recovery options</b> to run both preferences again. Your edits disappear on reload.',
     'Откроется автономное приложение с этим временем поломки. Нажми <b>Find recovery options</b> и сверь новый расчёт Least disruption с таблицей. Обновление страницы сбрасывает изменения.'),
    ('How the 234 windows were tested','Как проверяли 234 варианта поломки'),
    ('Each of three devices is available on both days from 09:00 to 17:00 in Asia/Almaty. A 30-minute start grid gives 15 one-hour, 13 two-hour and 11 three-hour windows per device and day. Every outage is evaluated separately against the same eight original bookings before the first shift. In 156 of 234 windows the outage misses every booking.',
     'Обе смены идут с 09:00 до 17:00. Для каждого из трёх устройств возможны 15 часовых, 13 двухчасовых и 11 трёхчасовых простоев с шагом в полчаса. Каждый раз расчёт начинается с исходных восьми броней до начала первой смены. 156 из 234 отказов не затронули ни одной брони.'),
    ('The restricted calculation can change the time, equipment and operator of every directly blocked test. It must keep all other assignments fixed. The second calculation can change any test. Both enforce the same required deadlines, availability, qualifications and dependencies, then prefer fewer changes.',
     'В первом расчёте разрешены изменения времени, стенда и оператора только у испытаний, попавших в период отказа этого устройства. Во втором можно изменить любое назначение. В обоих случаях обязательны сроки, доступность, квалификации и зависимости. Цель — изменить как можно меньше назначений.'),
    ('The 468 calculations represent a single controlled test fixture. A separate Python subset enumeration checked feasibility and minimum change counts, including every one of the 438 returned plans. These results give no estimate of incident frequency or time saved at a real laboratory. Local BR issue keys correspond to the same tests as the Jira LAB example.',
     'Все 468 расчётов относятся к одному учебному расписанию. Независимый перебор на Python проверил выполнимость, минимум изменений и все 438 найденных планов. По этим результатам нельзя оценить частоту аварий или экономию времени в реальной лаборатории. Здесь BR-101 соответствует LAB-1 в видео, BR-102 — LAB-2 и так далее.'),
    ('All 234 cases · CSV','Все 234 варианта · CSV'), ('Inputs and results · JSON','Данные и результаты · JSON'),('Independent check','Независимая проверка'),
    ('Original synthetic campaign · Read-only results · No connection to Jira','Учебные данные · Результаты доступны для чтения · Без подключения к Jira'),
    ('No overlap','Брони не затронуты'),('Only directly blocked work','Хватит переноса затронутых испытаний'),('Other work must change','Нужен дополнительный перенос'),
    ('No valid plan','Решения нет'),('Incomplete search','Поиск прерван'),
    ('The original plan still works.', 'Все назначения остаются в силе.'),
    ('Only directly blocked tests need to change.', 'Достаточно изменить прямо затронутые испытания.'),
    ('Changing only the blocked tests fails.', 'Придётся изменить ещё хотя бы одну бронь.'),
    ('Even the full schedule cannot meet every deadline.', 'Даже при полном пересчёте сохранить все сроки невозможно.'),
    ('The search did not settle this case.', 'Поиск не завершён.'),
    ("' Dec ", "' дек "), ("'none'", "'нет'"), ('Directly blocked — ', 'Заблокированы — '),
    ('Dependent — ', 'Зависят от них — '),
    ('Keep all other assignments fixed or allow changes across the lab. Both searches prove infeasibility on this time grid.', 'Оба расчёта исчерпали все варианты на заданной сетке времени.'),
    ('Restricted — ', 'Только затронутые — '), ('Full schedule — ', 'Все испытания — '),
    ('Changed bookings — ', 'Изменений — '), (' of 8', ' из 8'),('Try this outage offline →','Проверить в приложении →'),
]
for en, translated in words:
    assert en in ru, en
    ru = ru.replace(en, translated)
(base / 'outage-study-ru.html').write_text(ru.replace('__DATA__', json.dumps(mini, ensure_ascii=False).replace('</', '<\\/')))
