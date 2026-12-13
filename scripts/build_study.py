"""Build an offline, interactive explanation from validated synthetic results."""
from pathlib import Path
import json, hashlib

base = Path(__file__).resolve().parent.parent / 'docs' / 'evidence'
data = (base / 'outage-study.json').read_bytes()
check = json.loads((base / 'outage-cross-check.json').read_text())
report = json.loads(data)
assert hashlib.sha256(data).hexdigest() == check['sourceSHA256']
assert check['counts'] == report['summary']['counts'] == {
    'unaffected':232, 'direct-sufficient':72, 'wider-change-required':18, 'infeasible':8}
assert check['assignmentSetsChecked'] == 930 and check['solverCallsChecked'] == 990
assert check['recoveredOverlaps'] == report['summary']['recoveredOverlaps'] == {
    'limited':72, 'chain':72, 'flexible':90}
mini = {'byEquipment': report['summary']['byEquipment'], 'rows': [
    [c['equipmentId'], c['day'], c['start'], c['end'], c['duration'], c['direct'], c['dependent'],
     c['outcome'], c['limited']['status'], c['flexible']['status'], c['flexible']['changes'], c['chain']['status']]
    for c in report['cases']
], 'jobs': report['input']['jobs'], 'equipment': report['input']['equipment'], 'people': report['input']['operators']}
template = r"""<!doctype html>
<html lang="__LANG__"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BenchRescue · __TITLE__</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#13253f;background:white;font:16px/1.5 system-ui,-apple-system,sans-serif}
main{margin:auto;max-width:1250px;padding:28px 4vw 52px}header{display:flex;gap:16px;justify-content:space-between;flex-wrap:wrap;border-bottom:1px solid #d8e0ec;padding-bottom:16px}
header b{letter-spacing:-.035em;font-size:20px}
header span,.note,small,summary,p{color:#435672}h1,h2,p{margin:0 0 10px}h1,h2{line-height:1.12;letter-spacing:-.029em}
h1{font-size:clamp(28px,3.15vw,43px);margin-top:30px}h2{font-size:clamp(21px,2.2vw,29px)}p{max-width:75ch}
.result{font-size:18px;letter-spacing:-.01em;margin-bottom:25px}
nav,.key,.action{display:flex;gap:13px 22px;align-items:center;flex-wrap:wrap}
nav{margin:22px 0 19px}fieldset{display:flex;flex-wrap:wrap;gap:5px;padding:5px;border:1px solid #c0ccdf;border-radius:6px;min-width:0}
legend{font-size:13px;font-weight:600;padding:0 4px;color:#435672}
button{cursor:pointer;border:0;background:white;color:#183258;font:500 15px system-ui;padding:8px 12px;border-radius:3px;min-width:43px}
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
.row{display:grid;min-width:0;grid-template-columns:180px repeat(var(--num),minmax(46px,1fr));gap:5px;align-items:center;margin-bottom:6px}
.row>*{scroll-margin-left:190px;text-align:center;font:500 13px ui-monospace,monospace}
.row strong:first-child{font:600 15px system-ui;text-align:left;position:sticky;left:0;background:#fff;z-index:1;padding-block:10px}
.row button{height:42px;padding:0;font-weight:600;font-size:18px}
.row button[aria-pressed=true]{outline:3px solid #102444;outline-offset:2px}
.row button[aria-pressed=true]:focus-visible{outline-color:#101c2e;box-shadow:0 0 0 6px #96c7ff}
.example{margin-left:auto;color:#204bbb;text-decoration:underline;text-underline-offset:4px}
#detail{background:#f4f7fb;padding:23px 27px;min-height:235px;border:1px solid #d7e0eb;border-radius:6px}
#detail .time{font:500 15px ui-monospace,monospace;color:#385376}
#detail ul{padding-left:22px;margin-bottom:4px}#detail li{padding:.1em 0}
.action{margin-top:22px}
.test{font-weight:600}
.test:hover{color:#183688}a:focus-visible{outline:3px solid #112750}
#detail+p{margin-top:12px;font-size:14px}
header div{display:flex;flex-wrap:wrap;gap:20px}header a{font-size:15px}
@media(max-width:1010px){.grid{scroll-padding-inline-start:5px}.row strong:first-child{border-right:1px solid #d9e0ea}.row>*{scroll-margin-left:198px}}
@media(max-width:630px){.row>*{scroll-margin-left:125px}nav button{padding-inline:10px}.grid{padding-left:0}#detail{overflow-wrap:anywhere}}
a{color:#1a48b3;text-underline-offset:.2em}
details{border-top:1px solid #d7dfeb;padding-top:15px;margin-top:21px}summary{cursor:pointer;font-weight:600;margin-bottom:12px}
small{display:block;font-size:14px;margin-top:20px}strong b{color:#2247b5}
@media(max-width:630px){.row{grid-template-columns:113px repeat(var(--num),minmax(49px,1fr))}.row strong:first-child{font-size:13px}.key{gap:9px 15px}.example{margin:0}#detail{padding:19px 14px}nav{gap:12px}main{padding-inline:18px}.result{font-size:16px}}
::selection{background:#d0e1ff;color:#17376a}body{font-variant-numeric:tabular-nums}
.grid{scrollbar-color:#a6b9cf #f5f7fb}
nav fieldset{background:#fff}button:focus-visible,a:focus-visible,summary:focus-visible{outline-color:#2552bb}
#detail .time{font-size:14px;margin-bottom:8px}
#detail h2{font-size:clamp(20px,2vw,26px);line-height:1.25;text-wrap:balance}
#detail p{margin:5px 0}
#detail ul{margin:12px 0;line-height:1.55;padding-inline-start:18px}
#detail li{font-size:15px}
table{width:100%;border-collapse:collapse;text-align:left;margin-top:18px;font-size:15px}
th,td{padding:10px 8px;border-top:1px solid #d4dfea;text-align:left;vertical-align:middle}
th{font-weight:520}thead th{font-weight:600;font-size:13px;color:#435672}td:last-child{text-align:right}
td a{display:inline-flex;align-items:center;min-height:28px}
td.success{color:#115a4d}td.fail{color:#8a391b}
.near{display:flex;align-items:center;flex-wrap:wrap;gap:10px 20px;margin:14px 0 20px;font-size:15px;color:#334960}
.near strong{font-weight:550}
.near div{display:flex;gap:6px;flex-wrap:wrap}
.near button{font-size:14px;font-variant-numeric:tabular-nums;color:#2448b8;border:1px solid #c1cee2;min-height:36px}
.near button[aria-pressed=true]{background:#183257;color:white;border-color:#183257}
.row strong:first-child{min-width:0}
#detail+p{line-height:1.55}
#detail li strong{color:#133b86}summary{display:list-item}
@media(max-width:720px){
 nav{gap:8px;align-items:flex-start}fieldset{gap:2px}.example{margin:0;padding:6px 0}
 .key{font-size:13px}.key span{max-width:100%;align-items:center}
 .row{grid-template-columns:120px repeat(var(--num),minmax(49px,1fr))}.row strong:first-child{font-size:13px}
 table{font-size:14px}td,th{padding:9px 3px}thead th{font-size:12px}
 .near{display:block}.near div{margin-top:7px}
}
@media(max-width:540px){
 main{padding-top:16px}h1{margin-top:18px}header div{gap:6px 18px;font-size:14px}
 header{gap:6px}nav button{padding:8px 6px;font-size:14px}
 #detail table,#detail tbody{display:block}#detail thead{position:absolute;clip-path:inset(100%);width:1px;height:1px;overflow:hidden}
 #detail tr{display:grid;grid-template-columns:1fr auto;align-items:center;border-top:1px solid #d4dfea;margin-top:9px;padding-top:10px;gap:3px 9px}
 #detail td,#detail th{border:0;padding:0}#detail th{font-weight:600;grid-column:1/3}
 #detail td:last-child{text-align:left}#detail .time{font-size:13px}
 .near div{gap:8px}.near button{min-height:42px}
 .row strong:first-child{max-width:110px}.row{grid-template-columns:110px repeat(var(--num),minmax(49px,1fr))}
}
@media(max-width:370px){fieldset{padding:4px 2px}nav button{padding:8px 4px;font-size:13px}}
</style></head><body><main>
<header><b>BenchRescue</b><div><span>__LAB__</span>__SWITCH__</div></header>
<h1>__QUESTION__</h1>
<p class="result">__RESULT__</p>
<nav aria-label="__PICK__">
<fieldset><legend>__DAY__</legend><button data-day="2026-12-14">14 __DEC__</button><button data-day="2026-12-15">15 __DEC__</button></fieldset>
<fieldset><legend>__LENGTH__</legend><button data-dur="30">30 __MIN__</button><button data-dur="60">1 __HOUR__</button><button data-dur="120">2 __HOURS__</button><button data-dur="180">3 __HOURS__</button></fieldset>
<button class="example" id="reset">__RESET__</button>
</nav>
<div class="key" id="legend"></div>
<div class="grid" id="grid" role="group" aria-label="__GRID__"></div>
<div class="near"><strong>__COMPARE__</strong><div><button data-start="10:00">10:00</button><button data-start="10:30">10:30</button><button data-start="11:00">11:00</button></div></div>
<section id="detail" aria-live="polite" aria-atomic="true"></section>
<p>__OPEN__</p>
<details><summary>__METHOD__</summary>
<p>__ENUM__</p><p>__LOCKS__</p><p>__CHECKS__</p><p>__LIMIT__</p>
</details>
<div class="action"><a href="outage-study.csv">__CASES__</a><a href="outage-study.json">__DATA_LINK__</a><a href="outage-cross-check.json">__PYTHON__</a></div>
<small>__NOTE__</small>
</main>
<script>
const data=__DATA__;
const copy=__COPY__;
const $=s=>document.querySelector(s);
const tag=(parent,el,text,cls='')=>{const n=document.createElement(el);n.textContent=text;n.className=cls;parent.append(n);return n};
const nameOf=(list,id)=>list.find(r=>r.id===id).name;
const time=m=>{const hour=(Math.floor(m/60)+9)%24;return (m>=1440?'15':'14')+' __DEC__ '+String(hour).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
let day='2026-12-14',duration=180,equipment='chamber-a',start='09:00';
const nameEq=id=>copy.equipment[id]||nameOf(data.equipment,id);
const otherLanguage=document.querySelector('header a[lang]');
for(const [k,v]of Object.entries(copy.legend)){
 const label=tag($('#legend'),'span','');tag(label,'i',v[0],k);label.append(v[1]);
}
let shareTimer;
function select(row){
 equipment=row[0];start=row[2];
 const number=data.rows.indexOf(row)+1;
 const hash='#case='+number;
 clearTimeout(shareTimer);
 if(location.protocol!=='file:' && location.hash!==hash)shareTimer=setTimeout(()=>history.replaceState(null,'',hash),100);
 otherLanguage.hash=hash;
 for(const b of document.querySelectorAll('[data-start]'))b.setAttribute('aria-pressed',String(equipment==='electrical'&&day==='2026-12-14'&&duration===60&&start===b.dataset.start));
 for(const btn of $('#grid').querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn.dataset.id===row[0]+row[2]));
 const detail=$('#detail');detail.replaceChildren();
 tag(detail,'p',nameEq(row[0])+' · '+row[1].slice(-2)+' __DEC__ · '+row[2]+'–'+row[3]+' · UTC+05:00','time');
 tag(detail,'h2',copy.titles[row[7]]);
 const jobs=a=>a.length?a.join(', '):copy.none;
 tag(detail,'p',copy.blocked+jobs(row[5])+' · '+copy.dependent+jobs(row[6]));
 if(row[7]==='infeasible') tag(detail,'p',copy.impossible);
 if(row[10].length){
   const list=tag(detail,'ul','');
   for(const a of row[10]){
     const job=data.jobs.find(j=>j.issueKey===a.test),b=job.baseline,parts=[];
     if(b.start!==a.start)parts.push(time(b.start)+' → '+time(a.start));
     if(b.equipmentId!==a.equipment)parts.push(nameEq(b.equipmentId)+' → '+nameEq(a.equipment));
     if(b.operatorId!==a.operator)parts.push(nameOf(data.people,b.operatorId)+' → '+nameOf(data.people,a.operator));
     const li=tag(list,'li','');
     tag(li,'strong',a.test);
     li.append(' · '+(copy.jobs[job.issueKey]||job.summary)+' · '+parts.join(' / '));
   }
   const intact=row[6].filter(k=>!row[10].some(c=>c.test===k));
   if(intact.length)tag(detail,'p',copy.stays+jobs(intact)+'.');
 }
 const table=tag(detail,'table',''),header=tag(tag(table,'thead',''),'tr','');
 for(const text of copy.columns)tag(header,'th',text).scope='col';
 const tbody=tag(table,'tbody','');
 const url='../BenchRescue-offline.html?case='+number;
 for(const [i,scope] of ['direct','chain','all'].entries()){
   const status=[row[8],row[11],row[9]][i];
   const tr=tag(tbody,'tr','');
   const title=copy.policies[i];
   tag(tr,'th',title).scope='row';
   const success=status==='OPTIMAL';
   const label=success?copy.valid:copy.invalid;
   const cell=tag(tr,'td',label,success?'success':'fail');
   cell.dataset.status=status;
   const link=tag(tag(tr,'td',''),'a',copy.run,scope==='all'?'test':'restricted');
   link.href=url+(scope==='all'?'':'&scope='+scope);
   link.dataset.scope=scope;link.target='_blank';link.rel='noopener';
   link.setAttribute('aria-label',copy.run+' · '+title);
 }
}
function draw(){
 const grid=$('#grid');grid.replaceChildren();
 document.querySelectorAll('[data-day]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===day)));
 document.querySelectorAll('[data-dur]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.dur===duration)));
 const subset=data.rows.filter(r=>r[1]===day&&r[4]===duration);
 const starts=Array.from(new Set(subset.map(r=>r[2])));
 grid.style.setProperty('--num',starts.length);
 const hdr=tag(grid,'div','','row');tag(hdr,'strong',copy.start);for(const x of starts)tag(hdr,'span',x);
 for(const eq of data.equipment){
   const line=tag(grid,'div','','row');tag(line,'strong',nameEq(eq.id));
   for(const r of subset.filter(t=>t[0]===eq.id)){
      const btn=tag(line,'button',copy.legend[r[7]][0],r[7]);btn.dataset.id=eq.id+r[2];
      btn.title=nameEq(eq.id)+', '+r[2]+' – '+r[3]+', '+copy.legend[r[7]][1];btn.setAttribute('aria-label',btn.title);btn.onclick=()=>select(r);
   }
 }
 select(subset.find(r=>r[0]===equipment&&r[2]===start)||subset.find(r=>r[0]===equipment)||subset[0]);
 const btn=grid.querySelector('[aria-pressed=true]');
 const sticky=grid.querySelector('strong').getBoundingClientRect().width;
 const shifted=btn.getBoundingClientRect().left-grid.getBoundingClientRect().left;
 if(shifted<sticky || shifted>grid.clientWidth-btn.offsetWidth)grid.scrollLeft+=shifted-sticky-9;
}
for(const b of document.querySelectorAll('[data-day]'))b.onclick=()=>{day=b.dataset.day;draw()};
for(const b of document.querySelectorAll('[data-dur]'))b.onclick=()=>{duration=+b.dataset.dur;draw()};
for(const b of document.querySelectorAll('[data-start]'))b.onclick=()=>{day='2026-12-14';duration=60;equipment='electrical';start=b.dataset.start;draw()};
$('#reset').onclick=()=>{day='2026-12-14';duration=180;equipment='chamber-a';start='09:00';draw();$('#grid').scrollLeft=0};
function showHash(){
 const selected=data.rows[Number(new URLSearchParams(location.hash.slice(1)).get('case'))-1];
 if(selected){equipment=selected[0];day=selected[1];start=selected[2];duration=selected[4]}
 draw();
}
window.addEventListener('hashchange',showHash);
showHash();
</script></body></html>"""

# Static text and interactive controls come from the same localized lexicon.
phrases = {
    'TITLE':('Outage comparison','Сравнение поломок'),
    'LAB':('One synthetic lab · 14–15 Dec 2026','Учебная лаборатория · 14–15 декабря 2026'),
    'SWITCH':('<a lang="ru" href="outage-study-ru.html">По-русски</a>','<a lang="en" href="outage-study.html">English</a>'),
    'QUESTION':('When does a second booking need to move?', 'Когда придётся перенести ещё одно испытание?'),
    'RESULT':('Of 330 outages, <strong>98</strong> disrupted the schedule. Moving blocked tests alone saved <strong>72</strong> schedules. Including dependent tests saved the same 72. Looking across the lab saved <strong><b>90</b></strong>. In the remaining 8, no plan met every deadline.',
              'Из 330 поломок <strong>98</strong> нарушили график. Перенос только заблокированных испытаний спас <strong>72</strong> расписания. Если разрешить перенос зависимых работ, результат тот же. При пересмотре всего графика удалось спасти <strong><b>90</b></strong>. Ещё в 8 случаях уложиться во все сроки невозможно.'),
    'PICK':('Choose an outage window','Выбор времени поломки'),
    'DAY':('Day','День'), 'DEC':('Dec','дек'), 'MIN':('min','мин'), 'HOUR':('hour','час'), 'HOURS':('hours','часа'),
    'LENGTH':('Outage duration','Длительность простоя'),
    'RESET':('Show the video example','Показать пример из видео'),
    'GRID':('Choose an outage start by equipment','Выберите оборудование и начало поломки'),
    'COMPARE':('Compare one-hour outages on the electrical bench · 14 Dec','Сравните часовые поломки электростенда 14 декабря'),
    'OPEN':('Each row has three links. Try <b>Blocked tests only</b>, <b>Blocked tests and dependents</b>, or <b>All unlocked tests</b>. Choose <b>Find recovery options</b> to recalculate both preferences under that rule. Compare the result with the matching row. Reload to clear edits.',
            'В каждой строке есть три ссылки: <b>Только заблокированные</b>, <b>Заблокированные и зависимые</b> или <b>Все незакреплённые</b>. Нажмите <b>Find recovery options</b>, чтобы пересчитать оба варианта с этим правилом. Сравните результат с соответствующей строкой. Перезагрузите страницу, чтобы сбросить изменения.'),
    'METHOD':('How the 330 outages were tested','Как проверяли 330 поломок'),
    'ENUM':('Three devices, two shifts of 09:00–17:00 in Almaty. For each device and shift, outages of 30, 60, 120 and 180 minutes fit at 16, 15, 13 and 11 different starts on a half-hour grid. Of the 330 windows, 232 miss every booking.',
            'В каждую из двух смен с 09:00 до 17:00 по Алматы работали три устройства. При шаге 30 минут у поломок на 30, 60, 120 и 180 минут есть соответственно 16, 15, 13 и 11 возможных начал на каждое устройство и смену. Из 330 поломок 232 не задели ни одной брони.'),
    'LOCKS':('Each run starts from the same eight bookings before the first shift. Only the set of movable tests changes. They can change start time, device and operator. All three runs enforce the same eight required deadlines, equipment availability, operator shifts, qualifications and test dependencies. Each test requires one device and one operator for its entire duration.',
             'Каждый расчёт начинается с тех же восьми броней до начала первой смены. Меняется только список испытаний, для которых разрешено менять старт, оборудование и оператора. Во всех трёх режимах обязательны восемь сроков, доступность оборудования, смены, допуски и порядок испытаний. Один стенд и один оператор заняты на всё время испытания.'),
    'CHECKS':('All 990 searches ended with a proof of optimality or infeasibility on this grid. Each search was capped at 5 seconds and 200,000 nodes. A separate Python enumeration verified all 990 decisions, minimum change counts and all 930 complete plans. A shorter live search can stop early. A timeout alone never proves infeasibility.',
              'Все 990 запусков завершились доказательством оптимальности или невозможности на этой сетке. Лимит каждого запуска составлял 5 секунд и 200 000 узлов. Независимый перебор на Python сверил 990 исходов, минимальное число переносов и все 930 допустимых планов. В приложении лимит времени короче. Истечение времени не доказывает невозможность.'),
    'LIMIT':('The 18 additional recoveries involved just three different blocked tests, eight outages on chamber A and ten on the electrical bench. All eight unsolved cases were on the electrical bench. These windows overlap. They describe one example and do not measure real failure rates, human performance or savings.',
             'У 18 дополнительных решений всего три разные заблокированные задачи. Восемь поломок относятся к камере A, десять — к электростенду. Все восемь случаев без решения относятся к электростенду. Интервалы пересекаются. По одному примеру нельзя судить о реальной частоте поломок, работе диспетчеров или экономии.'),
    'CASES':('All 330 cases · CSV','Все 330 случаев · CSV'),
    'DATA_LINK':('Inputs and results · JSON','Данные и результаты · JSON'),
    'PYTHON':('Independent check','Независимая проверка'),
    'NOTE':('Synthetic schedule · No connection to Jira','Учебное расписание · Нет подключения к Jira'),
}
en = {
    'legend':{'unaffected':['–','No overlap'],'direct-sufficient':['D','Move blocked work only'],'wider-change-required':['+','Other work must move'],'infeasible':['×','No valid plan']},
    'titles':{'unaffected':'Every booking can stay in place.','direct-sufficient':'Moving only blocked work is enough.','wider-change-required':'A booking outside the dependency chain must change.','infeasible':'Even the full schedule cannot meet every deadline.'},
    'start':'Start time', 'equipment':{},'jobs':{},'none':'none','blocked':'Blocked — ','dependent':'Dependent — ',
    'impossible':'No complete plan satisfies all constraints on this grid, even with every booking unlocked.',
    'stays':'Dependent work that keeps its booking — ',
    'columns':['Tests allowed to move','Result on this grid','Run the same check'],
    'policies':['Blocked tests only','Blocked tests and dependents','All unlocked tests'],
    'run':'Open in planner','valid':'Optimal plan','invalid':'No valid plan',
}
ru = {
    'legend':{'unaffected':['–','Брони не затронуты'],'direct-sufficient':['D','Хватает прямого переноса'],'wider-change-required':['+','Нужны другие переносы'],'infeasible':['×','Решения нет']},
    'titles':{'unaffected':'Все брони остаются в силе.','direct-sufficient':'Хватит переноса заблокированных работ.','wider-change-required':'Нужно перенести испытание вне цепочки зависимостей.','infeasible':'Даже при полном пересчёте соблюсти все сроки нельзя.'},
    'start':'Начало','none':'нет','blocked':'Заблокированы — ','dependent':'Зависят от них — ',
    'equipment':{'chamber-a':'Термокамера A','chamber-b':'Термокамера B','electrical':'Электростенд'},
    'jobs':dict(zip(['BR-'+str(i) for i in range(101,109)],['Термопроверка батареи','Холодный старт','Сопротивление изоляции','Тепловой дрейф','Стабильность питания','Тепловая выдержка','Температурный цикл','Итоговая электропроверка'])),
    'impossible':'Даже если разрешить перенос всех работ, на этой сетке нет плана, который удовлетворяет всем условиям.',
    'stays':'Сохранили время и ресурсы зависимые испытания — ',
    'columns':['Что можно переносить','Результат на сетке','Повторить расчёт'],
    'policies':['Только заблокированные','Заблокированные и зависимые','Все незакреплённые'],
    'run':'Открыть планировщик','valid':'Оптимальный план','invalid':'Решения нет',
}

def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',',':')).replace('</','<\\/')

for i,(lang,copy) in enumerate([('en',en),('ru',ru)]):
    page=template.replace('__LANG__',lang)
    for key, texts in phrases.items():
        marker = '__'+key+'__'
        assert marker in page, marker
        page=page.replace(marker,texts[i])
    page=page.replace('__DATA__',encode(mini)).replace('__COPY__',encode(copy))
    target=base/('outage-study'+('-ru' if lang=='ru' else '')+'.html')
    target.write_text(page)
    print(target.name,len(page.encode('utf8')),'bytes')
