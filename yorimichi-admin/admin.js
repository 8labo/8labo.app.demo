'use strict';
const $=s=>document.querySelector(s),root=$('#root'),dlg=$('dialog');
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const yen=n=>'¥'+Number(n).toLocaleString('ja-JP'),sum=a=>a.reduce((x,y)=>x+y,0);
const roles=['全体管理者','サービス管理者','サービススタッフ','ゲストスタッフ'],titles=['ダッシュボード','イベント管理','予約管理','当日受付','会員管理','企業管理','売上管理','スタンプ管理','お知らせ管理','データ分析','スタッフ管理','システム設定'];
const rights={},sections=['dash','events','bookings','desk','people','firms','sales','stamps','notices','analysis','admin','defaults'];
let permissions=[],requestAction;
const can=k=>permissions.includes(k);
const allowed=a=>['close','logout'].includes(a)||can(({dup:'new',book:'bookings',history:'people',scan:'check'})[a]||a);
const shared=e=>visible(e)&&(can('allDesk')||e.desk==='有効');
const btn=(a,t,cl='')=>!allowed(a.split(':')[0])?'':`<button type="button" data-action="${a}" class="${cl}">${esc(t)}</button>`;
const field=(name,title,value='',type='text',attrs='required maxlength="100"')=>`<label>${title}<input name="${name}" value="${esc(value)}" type="${type}" ${attrs}></label>`;
const num=(name,title,v,min=0,max=10000000)=>field(name,title,v,'number','required min='+min+' max='+max);
const options=(list,val)=>list.map(([v,l])=>`<option value="${esc(v)}" ${String(val)===String(v)?'selected':''}>${esc(l)}</option>`).join('');
const select=(name,title,list,v)=>`<label>${title}<select name="${name}">${options(list.map((x,i)=>Array.isArray(x)?x:[x,x]),v)}</select></label>`;
const panel=(t,s)=>`<section class="panel"><h2>${esc(t)}</h2>${s||'該当データはありません'}</section>`;
const row=(l,r='')=>`<div class="item row"><div>${l}</div><div class="actions">${r}</div></div>`;
const stats=arr=>'<div class="stats">'+arr.map(([l,n])=>`<div class="stat">${l}<strong>${esc(n)}</strong></div>`).join('')+'</div>';
const pill=(s,w=false)=>`<span class="pill ${w?'warm':''}">${esc(s)}</span>`;
let db,user,tab=0,selected=0,revision,stream,task,timer,busy=false;
function msg(t){let out=dlg.open?dlg.querySelector('[role=alert]'):$('output');out.textContent=t;clearTimeout(timer);timer=setTimeout(()=>out.textContent='',4500)}
function modal(title,body,job,submit='保存する'){
 task=job;dlg.innerHTML=`<div class="row"><h2>${esc(title)}</h2>${btn('close','閉じる','mini')}</div><form>${body}<p role="alert"></p>${job?'<button class="primary">'+submit+'</button>':''}</form>`;
 dlg.showModal();dlg.scrollTop=0
}
dlg.onclose=()=>{stream?.getTracks().forEach(t=>t.stop());stream=null;task=null};
const cats=['ウェルネス','スポーツ','ラーニング','アウトドア','エクスペアリアンス','フード'];
let sb,subject,pendingCheck;
const label=id=>{const p=db.people.find(x=>x.id===id);return p?'８LABO ID '+String(p.lab).padStart(5,'0')+(p.name?'　'+p.name:''):'登録なし'};
const portal='../';
function gate(message){
 user=null;db=null;if(dlg.open)dlg.close();
 root.innerHTML=`<main class="panel login"><img src="https://8labo.github.io/yorimichi.app.demo/assets/logo.png" alt="よりみち同好会"><h1>８LABO 管理</h1><p>${esc(message)}</p><a href="../">公式アプリへ</a> <a href="../staff.html?v=save9">管理メニュー</a></main>`
}
async function call(op,body={}){
 const {data:{session}}=await sb.auth.getSession();
 if(!session||session.user.id!==subject)throw Error('再ログインしてください。');
 const r=await sb.rpc('yorimichi_demo_api',{op,body});
 if(r.error){
  const {code,message}=r.error;
  if(code==='40001')throw Error('別の画面で更新されています。入力内容を控えてから再読み込みしてください。');
  if(code==='42501'&&!message?.includes('WHERE'))throw Error('この操作を行う権限がありません。ログイン中のアカウントをご確認ください。');
  if(code==='PGRST301'||code==='PGRST303')throw Error('ログインの有効期限が切れました。再ログインしてください。');
  if(message==='invalid event')throw Error('イベントの入力内容、定員と予約人数を確認してください。');
  if(!code)throw Error('通信に失敗しました。保存状況を確認してください。');
  throw Error('処理を完了できませんでした。管理者にエラー番号をお知らせください（'+code+'）。')
 }
 return r.data
}
async function loadOffice(){
 const r=await call('office');
 permissions=r.permissions||[];
 rights[r.role]=sections.flatMap((k,i)=>(can(k)||(i===11&&can('logs')))?[i]:[]);
 if(!rights[r.role].length)throw Error('このサービスの管理権限がありません。');
 if(!r.db.events.every(e=>Number.isInteger(e.id)&&e.rows.every(t=>(t.m===undefined||/^[a-f0-9-]{36}$/.test(t.m))&&['予約済み','受付済み','待機中','取消済み','待機取消','返金記録済み'].includes(t.state))))throw Error('イベント情報を確認してください。');
 db=r.db;user={role:r.role,id:'８LABO'};revision=r.revision;
 if(!rights[user.role].includes(tab))tab=rights[user.role][0];
 syncEvent();
}
async function boot(){
 try{
  const c=window.EIGHTLABO_CONFIG;
  sb=window.supabase.createClient(c.supabaseUrl,c.supabasePublishableKey);
  const {data:{session}}=await sb.auth.getSession();
  if(!session)return gate('８LABO公式アプリでログイン後、管理メニューから開いてください。');
  subject=session.user.id;
  sb.auth.onAuthStateChange((event,s)=>{if(!s||s.user.id!==subject)gate('再度ログインしてください。')});
  await loadOffice();render()
 }catch{gate('よりみち同好会の管理権限がないか、接続できません。')}
}
async function save(action){
 if(pendingCheck){const body=pendingCheck;pendingCheck=null;await call('check',{revision,...body})}
 else {
  const {cmd,id,row}=requestAction;
  let idx=selected,value=true;
  switch(cmd){
   case 'new':case 'edit':{const {expense,rows,...fields}=current();value=fields;break}
   case 'add':value=current().rows.at(-1);break;
   case 'cancel':case 'promote':case 'refund':value=row;break;
   case 'cost':idx=+id;value=db.events.find(x=>x.id===idx).expense;break;
   case 'points':value=db.people.find(x=>x.id===id).points;break;
   case 'firm':value=db.firms.at(-1);break;
   case 'change':idx=+id;value=db.firms[idx].balance;break;
   case 'news':value=db.notices[0].text;break;
   case 'toggle':idx=+id;break;
   case 'settings':value=db.settings;break;
  }
  await call('save',{revision,action,cmd,idx,id,value})
 }
 try{await loadOffice()}catch{throw Object.assign(Error('保存は完了しました。最新情報を読み込むため画面を更新します。'),{saved:true})}
}
const method=e=>e.price===0?'無料':e.payment_method==='online'?'事前オンライン決済':'現地現金払い';
const methods=[['cash','現地現金払い'],['online','事前オンライン決済（準備中）']];
const list=()=>db.events.slice().sort((a,b)=>(a.iso+a.time).localeCompare(b.iso+b.time));
const active=r=>['予約済み','受付済み'].includes(r.state),count=e=>e.rows.filter(active).length;
const gross=e=>sum(e.rows.filter(active).map(r=>r.fee)),profit=e=>gross(e)-sum(e.expense)-sum(e.rows.filter(active).map(r=>e.payment_method==='online'?Math.round(r.fee*.036):0));
const visible=e=>e.state==='公開'||(e.state==='予約公開'&&new Date(e.release+'+09:00')<=new Date());
function status(e){return !visible(e)?e.state:count(e)>=e.max?'満員':count(e)>=e.min?'開催決定':'あと'+(e.min-count(e))+'人'}
const choices=()=>tab===3?list().filter(shared):list();
function syncEvent(){if(!choices().some(e=>e.id===selected))selected=choices()[0]?.id??0}
const eventOptions=()=>choices().map(e=>[e.id,e.iso+'　'+e.title]);
const picker=()=>'<select class="pick" aria-label="対象イベント" id="pick">'+options(eventOptions(),selected)+'</select>';
const meter=e=>`<div class="meter"><small>予約 ${count(e)} / ${Number(e.max)} 人</small><progress max="${Number(e.max)}" value="${count(e)}"></progress></div>`;
const eventName=e=>`<small>${esc(e.iso)}　${esc(e.time)}　／　${esc(cats[Number(e.kind)])}</small><b>${esc(e.title)}</b>${esc(e.place)}`;
const entry=(e,tools)=>row(eventName(e),pill(status(e),count(e)<e.min)+pill(method(e))+meter(e)+tools);
function dash(){
 let all=list().filter(visible),n=sum(all.map(count)),need=all.filter(e=>count(e)<e.min);
 return stats([['公開イベント',all.length+' 件'],['予約総数',n+' 人'],['開催判断待ち',need.length+' 件'],['会員',db.total+' 人']])+
 panel('開催判断待ち',need.map(e=>entry(e,btn('edit:'+e.id,'確認'))).join(''))+
 panel('開催予定',all.map(e=>entry(e,shared(e)?btn('desk:'+e.id,'受付へ'):'')).join(''))
}
function eventsTab(){return panel('日程順　／　全 '+list().length+' 件',list().map(e=>entry(e,btn('edit:'+e.id,'編集')+btn('dup:'+e.id,'複製')+btn('book:'+e.id,'名簿'))).join(''))}
function edit(e,dup){
 const s=db.settings,newItem=!e||dup;
 e=e||{title:'',time:'19:00–20:00',max:s.max,min:s.min,price:s.price,kind:0,c:2,door:true,guests:2,rows:[],payment_method:s.payment_method||'cash'};
 const [start,end]=e.time.split('–');
 modal(newItem?'イベントを作成':'イベントを編集',field('title','イベント名',e.title)+
 '<div class="form">'+field('iso','開催日',e.iso,'date')+select('kind','カテゴリー',cats.map((c,i)=>[i,c]),e.kind)+field('start','開始',start,'time')+field('end','終了',end,'time')+'</div>'+
 field('place','会場',e.place)+'<label>紹介文<textarea name="desc" required maxlength="700">'+esc(e.desc)+'</textarea></label>'+field('items','持ち物',e.items||'特になし')+
 '<div class="form">'+num('price','事前申込料金（円）',e.price)+select('payment_method','支払い方法',methods,e.payment_method||s.payment_method||'cash')+select('door','当日申込（事前申込料金＋500円）',['可','不可'],e.door?'可':'不可')+num('min','最少催行人数',e.min,1,999)+num('max','定員',e.max,1,999)+num('guests','同伴上限',e.guests,0,99)+select('insurance','保険',['任意加入','取り扱いなし','全員加入・料金込み','全員加入・別途'],e.insurance)+select('level','運動強度',['なし','軽め','中','高'],e.level)+select('c','写真',['体育館','海辺','ヨガ','コーヒー'].map((v,i)=>[i,v]),e.c)+select('desk','受付スタッフに共有',['無効','有効'],e.desk)+select('state','公開状態',['下書き','予約公開','公開','中止'],newItem?'下書き':e.state)+field('release','公開日時（日本時間）',e.release,'datetime-local','')+'</div><small>「公開」で一般画面に掲載します。中止にしても送金・返金は発生しません。</small>',f=>{
 if(!f.title.trim()||!f.place.trim()||f.start>=f.end||+f.min>+f.max||(!newItem&&count(e)>+f.max))throw Error('名称・会場・開始終了時刻・定員を確認してください。');
 if(f.state==='予約公開'&&(!f.release||f.release>=f.iso+'T'+f.start))throw Error('開始より前の公開日時を指定してください。');
 if(!newItem&&e.rows.length&&f.payment_method!==(e.payment_method||'cash'))throw Error('予約履歴があるイベントの支払い方法は変更できません。');
 const target=newItem?{id:db.events.length,rows:[],expense:[0,0,0,0]}:e;
 for(const k of ['kind','c','price','guests','min','max'])f[k]=Number(f[k]);
 Object.assign(target,f,{door:f.door==='可',time:f.start+'–'+f.end,day:+f.iso.slice(-2)});
 if(newItem)db.events.push(target);selected=target.id;tab=1;return 'イベント保存　'+target.title})
}
const current=()=>list().find(e=>e.id===selected);
function roster(){
 const e=current();if(!e||(tab===3&&!shared(e)))return '受付スタッフに共有された公開中のイベントがありません';
 const desk=tab===3,rows=e.rows.filter(r=>!desk||active(r));
 return picker()+panel(e.title,`<div class="row">${pill(status(e))} ${pill(method(e))} 受付済み ${rows.filter(r=>r.state==='受付済み').length} / ${count(e)}人<div class="actions">${desk?btn('scan','QR受付','primary'):btn('add','予約を追加','primary')+btn('csv','CSV出力')}</div></div><input class="pick" id="filter" type="search" placeholder="会員番号で絞り込み">`+
 rows.map(r=>row('<b>'+esc(label(r.m))+'</b>'+pill(r.state)+(r.cancel_source==='self'?' <small>本人取消・未決済</small>':'')+(desk?'':'　'+yen(r.fee)),desk?(r.state==='予約済み'&&visible(e)?btn('check:'+r.m,'受付する'):''):(r.state==='待機中'?btn('promote:'+r.m,'繰り上げ'):'')+(['予約済み','待機中'].includes(r.state)?btn('cancel:'+r.m,'取り消し','red'):'')+(r.state==='取消済み'&&r.fee&&r.payment_status!=='unpaid'&&can('refund')?btn('refund:'+r.m,'返金記録'):'') )).join(''))
}
function people(){return panel('会員一覧','<input class="pick" id="filter" placeholder="会員番号で検索">'+db.people.map(p=>{
 const rows=db.events.flatMap(e=>e.rows.filter(r=>r.m===p.id&&active(r)));
 return row('<b>'+esc(label(p.id))+'</b>参加 '+rows.filter(r=>r.state==='受付済み').length+'回 ・ '+p.points+' スタンプ',pill(p.blocked?'停止中':'有効',p.blocked)+btn('history:'+p.id,'履歴')+(can('block')?btn('block:'+p.id,p.blocked?'再開':'利用停止'):''))
 }).join(''))}
function sales(){
 const arr=list().filter(e=>e.state!=='下書き');
 return stats([['予約額',yen(sum(arr.map(gross)))],['経費',yen(sum(arr.map(e=>sum(e.expense))))],['概算利益',yen(sum(arr.map(profit)))],['受付人数',sum(arr.map(e=>e.rows.filter(r=>r.state==='受付済み').length))]])+
 panel('イベント別収支','<p class="sub">有効予約額から経費とオンライン決済手数料（カード3.6%想定、現金は0円）を差し引いた見込み額です。実際の入金とは連動しません。中止分は取消処理まで残ります。</p>'+btn('salescsv','CSV出力')+arr.map(e=>row(eventName(e),'予約 '+yen(gross(e))+' ／ 経費 '+yen(sum(e.expense))+' ／ 利益 '+yen(profit(e))+btn('cost:'+e.id,'経費入力'))).join(''))
}
function analysis(){
 const arr=list().filter(visible);
 return panel('カテゴリー別の予約率',cats.map((cat,i)=>{
 let a=arr.filter(e=>e.kind===i),n=sum(a.map(count)),m=sum(a.map(e=>e.max));
 return row(cat,`${n} / ${m} 人 <div class="meter"><progress value="${n}" max="${m||1}"></progress></div>${m?Math.round(n/m*100)+'%':'—'}`)}).join(''))+panel('企画別のキャンセル待ち',arr.map(e=>row(esc(e.title),e.rows.filter(r=>r.state==='待機中').length+' 人')).join(''))
}
function content(){
 switch(tab){
 case 0:return dash();case 1:return eventsTab();case 2:case 3:return roster();case 4:return people();
 case 5:return panel('企業別の補助残高',btn('firm','企業を追加','primary')+db.firms.map((f,i)=>row('<b>'+esc(f.name)+'</b>残高 '+yen(f.balance),btn('change:'+i,'購入・利用を記録'))).join(''));
 case 6:return sales();
 case 7:return panel('特典・付与履歴','<p>10個で '+yen(db.settings.benefit)+' 分。受付時に1個付与します。</p>'+db.people.map(p=>row(esc(label(p.id))+'　'+p.points+' 個',btn('points:'+p.id,'調整'))).join(''));
 case 8:return panel('ホームのお知らせ',btn('news','新規作成','primary')+db.notices.map((n,i)=>row(esc(n.text),pill(n.live?'掲載中':'非公開')+btn('toggle:'+i,n.live?'非公開にする':'掲載する'))).join(''));
 case 9:return analysis();

 case 11:return (can("defaults")?panel('初期値・特典',btn('settings','設定を編集')+'<p>標準支払い方法：'+esc(db.settings.payment_method==='online'?'事前オンライン決済（準備中）':'現地現金払い')+'<br>事前申込料金　'+yen(db.settings.price)+' ／ 定員 '+Number(db.settings.max)+'人 ／ 最少 '+Number(db.settings.min)+'人</p>10個特典 '+yen(db.settings.benefit)):'')+(can('logs')?panel('操作履歴（直近300件）',db.logs.map(([d,id,t])=>row(esc(d)+'　'+esc(id),esc(t))).join('')):'')
 }
}
function render(){
 syncEvent();
 if(!rights[user.role].includes(tab))throw Error('操作権限がありません');
 root.innerHTML=`<div class="shell"><aside><img src="https://8labo.github.io/yorimichi.app.demo/assets/logo.png" alt="よりみち同好会"><nav>${rights[user.role].map((i,pos)=>`<button data-action="tab:${i}" class="${i===tab?'active':''}"><span>${String(pos+1).padStart(2,'0')}</span>${titles[i]}</button>`).join('')}</nav></aside><main><header><div>${pill(roles[user.role])}　${esc(user.id)}</div><div class="actions"><a href="../staff.html?v=save9">８LABO 管理</a><a href="https://8labo.github.io/yorimichi.app.demo/" target="_blank" rel="noopener">一般画面 ↗</a>${btn('logout','ログアウト')}</div></header><div class="eyebrow">YORIMICHI　／　運営管理</div><div class="row"><h1>${titles[tab]}</h1>${tab<2?btn('new','＋ イベント作成','primary'):''}</div><p class="sub">８LABO 共通ID連携中　／　よりみち同好会の運営データ</p>${content()}</main></div>`;
 const nav=$('nav');nav.scrollLeft=$('.active').offsetLeft-30
}
function csv(rows){
 const text=rows.map(line=>line.map(v=>'"'+String(v).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+text],{type:'text/csv;charset=utf-8'}));a.download='yorimichi-'+(tab===6?'sales':'list-'+selected)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
function check(id){
 const e=current(),r=e.rows.find(r=>r.m===id&&r.state==='予約済み'),p=db.people.find(p=>p.id===id);
 if(!visible(e)||!r||!p||p.blocked)throw Error('受付済み、対象外、または予約がありません。');
 pendingCheck={member:id,event:e.id};return '受付　'+label(id)+' ／ '+e.title
}
async function scan(){
 modal('QR受付','<video playsinline muted></video>'+field('code','８LABO ID',''),f=>check(db.people.find(p=>String(p.lab).padStart(5,'0')===f.code.trim().normalize('NFKC').padStart(5,'0'))?.id),'受付する');
 const v=$('video');
 try{
 if(!window.BarcodeDetector)throw Error();
 const reader=new BarcodeDetector({formats:['qr_code']});
 const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
 if(!v.isConnected||!dlg.open){s.getTracks().forEach(t=>t.stop());return}
 stream=s;v.srcObject=s;await v.play();
 while(v.isConnected&&dlg.open&&stream===s){
 const hit=(await reader.detect(v))[0];
 if(hit&&/^8LABO:[0-9]+$/.test(hit.rawValue)){dlg.querySelector('input').value=hit.rawValue.slice(6);break}
 await new Promise(r=>setTimeout(r,300))
 }
 }catch{if(v.isConnected)v.replaceWith('カメラが利用できない場合は番号で受付できます。')}
}
function ask(t,fn){modal(t,'<p>この操作を記録します。</p>',fn,'確定する')}
async function run(command){
 const [a,id]=command.split(':'),i=+id,e=db.events.find(x=>x.id===i),p=db.people.find(x=>x.id===id),cur=current(),r=cur?.rows.find(x=>x.m===id&&['予約済み','待機中','取消済み'].includes(x.state));
 if(a==='logout'){await sb.auth.signOut({scope:'local'});return location.replace('../')}
 if(a==='close')return dlg.close();
 if(a==='tab'){if(!rights[user.role].includes(i))return;tab=i;render();scrollTo(0,0);return}
 if(!rights[user.role].includes(tab))return;
 const allow={new:[0,1],edit:[0,1],dup:[1],desk:[0],book:[1],check:[3],scan:[3],add:[2],cancel:[2],promote:[2],refund:[2],csv:[2],history:[4],block:[4],firm:[5],change:[5],salescsv:[6],cost:[6],points:[7],news:[8],toggle:[8],settings:[11]};
 if(!allow[a]?.includes(tab)||!allowed(a))return;
 requestAction={cmd:a==='dup'?'new':a,id,row:cur?.rows.indexOf(r)};
 switch(a){
 case 'edit':case 'dup':case 'new':return edit(e,a==='dup');
 case 'desk':case 'book':selected=i;tab=a==='desk'?3:2;return render();
 case 'check':return check(id);
 case 'scan':scan();return;
 case 'add':if(!db.people.length)return msg('登録済みの会員がいません。会員証から利用登録してください。');return modal('予約を追加',select('id','会員番号',db.people.filter(p=>!p.blocked&&!cur.rows.some(r=>r.m===p.id&&!['返金記録済み','待機取消'].includes(r.state)&&!(r.state==='取消済み'&&r.cancel_source==='self'))).map(p=>[p.id,label(p.id)]))+num('fee','参加費（円）',cur.price),f=>{
 if(!visible(cur)||!f.id)throw Error('公開中のイベントと会員を選択してください。');
 if(db.people.find(p=>p.id===f.id)?.blocked)throw Error('会員の利用が停止されています。');const state=count(cur)>=cur.max?'待機中':'予約済み';cur.rows.push({m:f.id,fee:+f.fee,state});return state+'　'+label(f.id)});
 case 'cancel':return ask('予約を取り消しますか？',()=>{r.state=r.state==='待機中'?'待機取消':r.fee?'取消済み':'返金記録済み';return '取消　'+label(id)});
 case 'refund':return ask('返金済みとして記録しますか？ 送金は行いません。',()=>{r.state='返金記録済み';return '返金記録　'+label(id)});
 case 'promote':if(count(cur)>=cur.max||cur.rows.find(r=>r.state==='待機中')!==r||!visible(cur))throw Error('空席がある場合に先着順で繰り上げられます。');r.state='予約済み';return '繰り上げ　'+label(id);
 case 'csv':return csv([['イベント','会員','状態','参加費'],...cur.rows.map(r=>[cur.title,label(r.m),r.state,r.fee])]);
 case 'salescsv':return csv([['開催日','企画','予約額','経費','概算利益'],...list().filter(e=>e.state!=='下書き').map(e=>[e.iso,e.title,gross(e),sum(e.expense),profit(e)])]);
 case 'cost':return modal(e.title,['会場費','人件費','備品・消耗品','その他'].map((l,i)=>num('c'+i,l,e.expense[i])).join(''),f=>{e.expense=e.expense.map((_,i)=>+f['c'+i]);return '経費入力　'+e.title});
 case 'history':return modal(label(id),list().flatMap(e=>e.rows.filter(r=>r.m===id).map(r=>row(esc(e.title),r.state))).join('')||'履歴なし');
 case 'block':return ask('会員の利用状態を変更しますか？',()=>{p.blocked=!p.blocked;return id+(p.blocked?' 停止':' 再開')});
 case 'firm':return modal('企業を追加',field('name','企業の管理名')+num('balance','初期残高',0),f=>{db.firms.push({name:f.name,balance:+f.balance});return '企業追加　'+f.name});
 case 'change':case 'points':{
 const item=p||db.firms[i],k=p?'points':'balance';
 return modal(p?label(id):item.name,num('amount','増減（消費はマイナス）',0,-item[k])+field('reason','理由'),f=>{item[k]+=+f.amount;return (p?id:item.name)+' '+f.amount+' '+f.reason})}
 case 'news':return modal('お知らせを作成',field('text','一般画面の掲載文'),f=>{db.notices.unshift({text:f.text,live:false});return 'お知らせ作成'});
 case 'toggle':db.notices[i].live=!db.notices[i].live;return '掲載状態変更　'+db.notices[i].text;
 case 'settings':return modal('初期値・特典',select('payment_method','標準支払い方法',methods,db.settings.payment_method||'cash')+num('price','事前申込料金',db.settings.price)+num('max','定員',db.settings.max,1)+num('min','最少催行人数',db.settings.min,1)+select('benefit','10個特典（円）',[500,1000],db.settings.benefit),f=>{if(+f.min>+f.max)throw Error('定員を確認してください');for(let k of Object.keys(f))db.settings[k]=k==='payment_method'?f[k]:+f[k];return '設定更新'})
 }
}
async function execute(fn){
 if(busy)return;busy=true;
 try{
 const eventForm=dlg.open&&['new','edit'].includes(requestAction?.cmd);
 const before=eventForm?{events:structuredClone(db.events),selected,tab}:null;
 const action=await fn();
 if(typeof action==='string'){
 try{await save(action)}catch(err){
  if(before&&!err.saved&&user&&dlg.open){
   db.events=before.events;selected=before.selected;tab=before.tab;
   const note=dlg.querySelector('[role=alert]');note.textContent=err.message;note.scrollIntoView({block:'nearest'});return
  }
  alert(err.message);location.reload();return
 }
 dlg.close();render();msg(action)
 }
 }catch(err){const el=dlg.open?dlg.querySelector('[role=alert]'):$('#root [role=alert]');if(el)el.textContent=err.message;else msg(err.message)}
 finally{busy=false}
}
document.addEventListener('submit',ev=>{ev.preventDefault();const f=Object.fromEntries(new FormData(ev.target));if(user&&task)execute(()=>task(f))});
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-action]');if(b&&user)execute(()=>run(b.dataset.action))});
document.addEventListener('change',ev=>{if(ev.target.id==='pick'){selected=+ev.target.value;render()}});
document.addEventListener('input',ev=>{if(ev.target.id==='filter')document.querySelectorAll('.item').forEach(el=>el.hidden=!el.textContent.toLowerCase().includes(ev.target.value.trim().toLowerCase()))});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
boot();

