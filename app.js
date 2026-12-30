const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').trim().toLowerCase().replace(/[’]/g,"'").replace(/\s+/g,' ');
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const input=$('#query'),suggest=$('#suggestions'),results=$('#results'),status=$('#status');
let data,meta,examples={},current='attain',mode='literal',filter='全部',keys=[],groups=new Map();
const common={
 'concentrate on':'專注於','expose to':'使……接觸或暴露於','be exposed to':'暴露於',
 'be interested in':'對……有興趣','look forward to':'期待','take care of':'照顧',
 'depend on':'依靠，取決於','different from':'與……不同','in order to':'為了',
 'take part in':'參與','be afraid of':'害怕','be responsible for':'負責',
 'come up with':'想出','as well as':'以及','according to':'根據'
};
async function readGzip(path){
 const r=await fetch(path);if(!r.ok)throw Error(path+' HTTP '+r.status);
 const bytes=Uint8Array.from(atob((await r.text()).trim()),c=>c.charCodeAt(0));
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
 return JSON.parse(await new Response(stream).text());
}
function lemma(w){let seen=new Set();while(own(meta.lemmas,w)&&meta.lemmas[w]!==w&&!seen.has(w)){seen.add(w);w=meta.lemmas[w]}return w}
function sectionGroup(s){
 if(/文意選填/.test(s))return '文意選填';
 if(/閱讀/.test(s))return '閱讀';
 if(/詞彙|字彙|詞彙與慣用語/.test(s))return '詞彙';
 if(/綜合/.test(s))return '綜合';
 if(/混合/.test(s))return '混合';
 if(/翻譯|寫作|作文|簡答/.test(s))return '非選擇';
 return '其他';
}
function source(y){return meta.sources.find(s=>s.year===Number(y))?.pdf||''}
function meaning(w){return String((own(common,w)?common[w]:'')||(own(data.meanings,w)?data.meanings[w]:'')||'').replace(/\\n/g,'\n')}
function posOf(m){const a=[...m.matchAll(/(?:^|\n|\s)(n|v|vt|vi|adj|adv|prep|conj|pron|a|s)\./g)].map(x=>x[1]);return [...new Set(a)].join(' / ')||'詞性未標註'}
function highlight(text,terms){
 const t=String(text),list=terms.filter(Boolean).sort((a,b)=>b.length-a.length);
 if(!list.length)return esc(t);
 const pattern=list.map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
 const re=new RegExp('\\b('+pattern+')\\b','gi');let out='',last=0;
 for(const m of t.matchAll(re)){out+=esc(t.slice(last,m.index))+'<mark>'+esc(m[0])+'</mark>';last=m.index+m[0].length}
 return out+esc(t.slice(last));
}
function mergeForms(w){
 const base=lemma(w),forms=groups.get(base)||[w],years=new Map();
 for(const f of forms)for(const hit of (own(data.index,f)?data.index[f]:[])){
  if(!years.has(hit.year))years.set(hit.year,{year:hit.year,count:0,sections:new Set(),questions:new Set()});
  const y=years.get(hit.year);y.count+=hit.count;hit.sections.forEach(s=>y.sections.add(s));hit.questions.forEach(q=>y.questions.add(q));
 }
 return {forms,hits:[...years.values()].map(y=>({...y,sections:[...y.sections],questions:[...y.questions]}))};
}
function go(q,{scroll=false,history=true}={}){
 current=norm(q);if(!current)return;
 input.value=current;mode='literal';filter='全部';suggest.hidden=true;
 if(history){const u=new URL(location.href);u.searchParams.set('q',current);u.hash='';window.history.pushState({},'',u)}
 if(data)render();
 if(scroll)results.scrollIntoView({behavior:'smooth',block:'start'});
}
function relatedTo(w){
 const base=lemma(w),related=new Map();
 for(const [p,m] of Object.entries(common)){if(p.split(' ').some(x=>x===w||x===base))related.set(p,{phrase:p,meaning:m,count:(data.phrases[p]||[]).reduce((n,h)=>n+h.count,0),priority:1})}
 for(const p of Object.keys(data.phrases)){if(related.has(p)||!meaning(p)||!p.split(' ').some(x=>x===w||x===base))continue;
  related.set(p,{phrase:p,meaning:meaning(p),count:data.phrases[p].reduce((n,h)=>n+h.count,0),priority:0})}
 return [...related.values()].sort((a,b)=>b.priority-a.priority||b.count-a.count).slice(0,6);
}
function render(){
 const isPhrase=current.includes(' '),hasWord=own(data.index,current),hasPhrase=own(data.phrases,current),m=meaning(current);
 status.hidden=true;results.hidden=false;
 if(!hasWord&&!hasPhrase&&!m){
  results.innerHTML='<div class="notice"><h2>找不到「'+esc(current)+'」的紀錄</h2><p>請確認拼法，或查詢單字原形。索引僅涵蓋可擷取的試題文字，片語以連續字形比對。</p></div>';return;
 }
 const combined=!isPhrase&&mode==='merged'?mergeForms(current):null;
 const forms=combined?combined.forms:[current];
 const hits=combined?combined.hits:(isPhrase?(hasPhrase?data.phrases[current]:[]):(hasWord?data.index[current]:[]));
 const count=hits.reduce((n,h)=>n+h.count,0),years=new Map(hits.map(h=>[h.year,h.count]));
 const latest=hits.length?Math.max(...hits.map(h=>h.year)):null;
 const coverage=meta.sources.map(s=>s.year).sort((a,b)=>a-b),n=coverage.length;
 const score=Math.min(100,Math.round(count/n*10+years.size/n*50));
 const max=Math.max(1,...years.values());
 const types=new Map();for(const h of hits)for(const g of new Set(h.sections.map(sectionGroup)))types.set(g,(types.get(g)||0)+1);
 const popular=[...types].sort((a,b)=>b[1]-a[1]).map(x=>x[0]).join('、')||'尚無紀錄';
 const chart=coverage.map(y=>{const v=years.get(y)||0;return '<div class="bar-col" title="'+y+' 學年度 '+v+' 次"><b>'+v+'</b><div class="bar" style="height:'+Math.max(2,Math.round(v/max*85))+'px"></div><small>'+y+'</small></div>'}).join('');
 const base=lemma(current);
 const baseHint=!isPhrase&&base!==current?'<p class="hint">可能的原形 <button class="chip" data-query="'+esc(base)+'">'+esc(base)+'</button></p>':'';
 const toggles=isPhrase?'':'<div class="toggle" aria-label="字形統計方式"><button data-mode="literal" class="'+(mode==='literal'?'selected':'')+'">字面字形</button><button data-mode="merged" class="'+(mode==='merged'?'selected':'')+'">合併字形</button></div>';
 const formText=combined?'<p class="hint">合併字形　'+forms.map(esc).join('、')+'</p>':'';
 const related=isPhrase?[]:relatedTo(current);
 const phraseHtml=related.length?'<section class="card wide"><h3>常見片語與搭配</h3><p class="muted">點選搭配可查看連續字形的比對紀錄。</p><div class="phrases">'+related.map(p=>'<button class="phrase-btn" data-query="'+esc(p.phrase)+'">'+esc(p.phrase)+'<small>'+esc(p.meaning)+' · '+p.count+' 次</small></button>').join('')+'</div></section>':'';
 const excerpts=[];const seen=new Set();for(const f of forms){if(!own(examples,f))continue;const e=examples[f],id=e.year+'|'+e.question+'|'+e.text;if(!seen.has(id)){seen.add(id);excerpts.push(e)}}
 const excerptHtml=excerpts.length?excerpts.slice(0,5).map(e=>'<div class="excerpt"><p>'+highlight(e.text,forms)+'</p><div class="muted">'+e.year+' 學年度 · '+esc(e.section||'題型未辨識')+' · 第 '+esc(e.question||'?')+' 題　<a href="'+esc(source(e.year))+'" target="_blank" rel="noopener">官方題本 ↗</a></div></div>').join(''):'<p class="muted">此查詢尚無收錄的短摘錄，請參閱下方官方題本。</p>';
 results.innerHTML='<div class="result-heading"><div><div class="section-kicker">SEARCH RESULTS</div><h2>查詢結果</h2></div><span class="scope">統計範圍　'+coverage[0]+'–'+coverage.at(-1)+' 學年度</span></div>'+
 '<div class="result-grid"><section class="card"><div class="word-line"><strong class="word">'+esc(current)+'</strong><span class="tag">'+esc(isPhrase?'片語':posOf(m))+'</span></div>'+
 '<p class="meaning">'+esc(m||'暫無中文釋義')+'</p>'+baseHint+toggles+formText+
 '<div class="metrics"><div class="metric"><b>'+count+'</b><small>出現次數</small></div><div class="metric"><b>'+years.size+'</b><small>出現年度</small></div><div class="metric"><b>'+(latest||'—')+'</b><small>最近年度</small></div></div>'+
 '<p class="hint">'+(isPhrase?'片語依連續字形比對。':mode==='merged'?'依字典推定的字形加總，可能含同形異義字。':'大小寫合併，依搜尋字面計次。')+'</p></section>'+
 '<section class="card"><h3>出題頻率分析</h3><div class="score-label"><span>複習參考分</span><b>'+score+' / 100</b></div><div class="score-track"><span style="width:'+score+'%"></span></div>'+
 '<p class="muted">常見題型　'+esc(popular)+'</p><div class="chart-scroll"><div class="chart" style="grid-template-columns:repeat('+n+',minmax(0,1fr))" role="img" aria-label="各學年度出現次數">'+chart+'</div></div>'+
 '<p class="hint">參考分僅供複習排序。<a href="#method">查看計算方式</a></p></section>'+
 phraseHtml+'<section class="card wide"><div class="subhead"><h3>歷屆出現位置</h3><select id="type-filter" aria-label="篩選題型"><option>全部</option>'+['詞彙','綜合','文意選填','閱讀','混合','非選擇','其他'].map(t=>'<option>'+t+'</option>').join('')+'</select></div>'+
 '<p class="hint">題型與題號由文字位置推定。各年度的題號為該字命中題號清單。</p><div id="location-list" class="locations"></div></section>'+
 '<section class="card wide"><h3>題目短摘錄</h3>'+excerptHtml+'<p class="hint">摘錄為代表性短片段，完整內容請參閱官方題本。</p></section></div>';
 $('#type-filter').value=filter;$('#type-filter').onchange=e=>{filter=e.target.value;renderLocations(hits)};renderLocations(hits);
}
function renderLocations(hits){
 const list=[...hits].filter(h=>filter==='全部'||h.sections.some(s=>sectionGroup(s)===filter)).sort((a,b)=>b.year-a.year);
 $('#location-list').innerHTML=list.length?list.map(h=>'<div class="loc"><b>'+h.year+' 學年度</b><span>'+esc(h.sections.filter(s=>filter==='全部'||sectionGroup(s)===filter).join('、')||'題型未辨識')+'<br><small class="muted">題號 '+esc(h.questions.join('、')||'未辨識')+'</small></span><a href="'+esc(source(h.year))+'" target="_blank" rel="noopener">官方題本 ↗</a><span class="muted">'+h.count+' 次</span></div>').join(''):'<p class="hint">沒有可辨識的紀錄。</p>';
}
function showSuggestions(){
 if(!data)return;const q=norm(input.value);if(!q){suggest.hidden=true;return}
 const list=keys.filter(w=>w.startsWith(q)&&w!==q).sort((a,b)=>a.length-b.length||a.localeCompare(b)).slice(0,7);
 suggest.innerHTML=list.map(w=>'<button type="button" data-query="'+esc(w)+'">'+esc(w)+'</button>').join('');suggest.hidden=!list.length;
}
document.addEventListener('click',e=>{
 const q=e.target.closest('[data-query]');if(q){go(q.dataset.query,{scroll:!q.closest('.quick')&&!q.closest('.suggestions')});return}
 const m=e.target.closest('[data-mode]');if(m){mode=m.dataset.mode;filter='全部';render();return}
 if(!e.target.closest('.search-box'))suggest.hidden=true;
});
input.addEventListener('input',showSuggestions);
input.addEventListener('keydown',e=>{if(e.key==='Escape')suggest.hidden=true});
$('#search-form').addEventListener('submit',e=>{e.preventDefault();go(input.value,{scroll:true})});
window.addEventListener('popstate',()=>go(new URL(location.href).searchParams.get('q')||'attain',{history:false}));
async function load(){
 try{
  const main=await Promise.all([readGzip('data.gz.b64'),fetch('meta.json').then(r=>{if(!r.ok)throw Error('meta');return r.json()})]);
  [data,meta]=main;
  if(!data.index||!data.meanings||!data.phrases||!meta.sources.length)throw Error('索引格式錯誤');
  for(const w of Object.keys(data.index)){const b=lemma(w);if(!groups.has(b))groups.set(b,[]);groups.get(b).push(w)}
  keys=[...new Set([...Object.keys(data.index),...Object.keys(data.phrases),...Object.keys(common)])];
  $('#coverage-list').innerHTML=[...meta.sources].sort((a,b)=>a.year-b.year).map(s=>'<a class="year-pill" href="'+esc(s.pdf)+'" target="_blank" rel="noopener">'+s.year+' 學年度 ↗</a>').join('');
  go(new URL(location.href).searchParams.get('q')||'attain',{history:false});
  readGzip('examples.gz.b64').then(x=>{examples=x;if(data)render()}).catch(()=>{});
 }catch(err){
  status.hidden=false;status.innerHTML='<strong>單字索引載入失敗</strong><p>請檢查網路連線後重新載入。</p><button id="retry">重新載入</button>';
  $('#retry').onclick=()=>location.reload();results.hidden=true;
 }
}
load();
