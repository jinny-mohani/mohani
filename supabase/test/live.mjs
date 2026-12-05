const URL_='https://syrmuomgxwdljhrvqwux.supabase.co', KEY='sb_publishable_xR-6QAuXAtcR6jDZNrRoxg_yQnpBREP';
const H=(tok)=>({apikey:KEY,'Content-Type':'application/json',...(tok?{Authorization:'Bearer '+tok}:{})});
async function anon(){const r=await fetch(URL_+'/auth/v1/signup',{method:'POST',headers:H(),body:JSON.stringify({data:{}})});const j=await r.json();if(!j.access_token)throw new Error('signup '+JSON.stringify(j));return j.access_token;}
async function rpc(tok,fn,args){const r=await fetch(URL_+'/rest/v1/rpc/'+fn,{method:'POST',headers:H(tok),body:JSON.stringify(args||{})});const t=await r.text();try{return JSON.parse(t)}catch{return {status:r.status,t}}}
const ok=(name,cond,extra='')=>console.log((cond?'✅':'❌')+' '+name+(extra?'  '+extra:''));
const A=await anon(), B=await anon(), C=await anon();
let r=await fetch(URL_+'/rest/v1/trips?select=*',{headers:H(A)}); ok('표 직접 읽기 막힘',r.status>=400,String(r.status));
r=await rpc(A,'_random_id',{len:5}); ok('도우미 함수 직접 호출 막힘',!(typeof r==='string'),JSON.stringify(r).slice(0,80));
const c=await rpc(A,'create_trip',{p_trip:{title:'[시험] 연결 확인',startDate:'2026-12-19',endDate:'2026-12-21'},p_members:[{name:'지니',isOwner:true},{name:'민지'}]});
ok('여행 만들기',c.ok,c.code&&'code ok'); const code=c.code, minji=c.members[1].id, tripId=c.trip.id;
const p=await rpc(A,'save_row',{p_code:code,p_table:'checklist',p_row:{title:'고데기',group:'개인 짐'}}); ok('개인 항목 저장',p.ok);
await rpc(A,'save_row',{p_code:code,p_table:'checklist',p_row:{title:'숙소 예약',group:'공통',assignee:'각자'}});
let l=await rpc(C,'load_trip',{p_code:code}); ok('외부인은 내용 못 봄',l.error==='not_member',l.error);
l=await rpc(C,'trip_preview',{p_code:code}); ok('외부인도 미리보기(제목·자리)는 봄',l.ok&&l.members.length===2);
l=await rpc(B,'claim_seat',{p_code:code,p_member_id:minji}); ok('민지 자리 고르기',l.ok);
l=await rpc(B,'load_trip',{p_code:code}); ok('민지는 공통만, 지니 개인 항목 안 보임',l.ok&&l.checklist.length===1&&l.checklist[0].title==='숙소 예약');
l=await rpc(B,'my_trips'); ok('민지 내 여행 목록',l.ok&&l.trips.length===1);
// 사진 올리기
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
const up=async(tok,name)=>(await fetch(URL_+'/storage/v1/object/photos/'+name,{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+tok,'Content-Type':'image/png'},body:png})).status;
let s=await up(B,tripId+'/test-'+Date.now()+'.png'); ok('멤버는 사진 올리기 됨',s===200,String(s));
s=await up(C,tripId+'/hack-'+Date.now()+'.png'); ok('외부인은 사진 올리기 막힘',s>=400,String(s));
for(const t of [A,B,C]) await rpc(t,'delete_me');
console.log('시험 계정 3개 지움. 남은 것: 시험 여행 1개(자리는 떠난 친구), 1px 시험 사진 1장 — trip', tripId);
