import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {JSDOM,VirtualConsole} from 'jsdom';
import {checkPublic,fromMonid,fromMonidBatch,review,target,dollars} from '../review.mjs';
import {samples} from '../samples.mjs';
import {listIssues,demoFixture} from '../source/monid.mjs';

test('dated cards and evidence links',()=>{
  assert.deepEqual(samples.map(i=>review(i).kind),['withdrawn','suggestion','pool','terms']);
  assert.deepEqual(samples.map(i=>review(i).amount),[600,150,1000,150]);
  assert.deepEqual(samples.map(i=>review(i).rows.length),[3,2,3,3]);
  for(const s of samples)for(const line of review(s).rows)assert.ok(line.url.startsWith('https://github.com/'));
});
test('currency cues do not silently convert non-USD values or abbreviations',()=>{
  for(const [s,v] of [['USD 100.10',100.1],['$1,000',1000],['US$275',275],['AUD $10',null],['EUR 21',null],['$20k',null],['$4.237',null],['$3,70',null],['$0',null]])assert.equal(dollars(s),v,s);
});
test('external URLs, fragments and alternate hosts stay out',()=>{
  for(const url of ['http://github.com/A/B/issues/1','https://github.com@not-here.test/A/B/issues/2','https://github.com/a/../issues/3','https://github.com/a/b/pull/1','https://github.com/a/b/issues/2?token=anything','https://github.com/a/b/issues/2#next','https://github.com/a/b/issues/0'])assert.throws(()=>target(url));
});
test('public issue request rejects private markers, duplicates and PRs from files',()=>{
  const item={url:samples[0].url,title:'standalone',body:'',state:'open'};
  for(const value of [null,{issues:[]},{issues:[item,item]},{issues:[{...item,state:'unknown'}]},{issues:[{...item,is_pull_request:true}]},{issues:[{...item,private:true}]}])assert.throws(()=>fromMonid(value));
});
test('new dollar mentions stay unverified and author identity matters',()=>{
  const it={...samples[0],state:'open',comments:[{...samples[0].comments[0],issuer:false}]};
  assert.equal(review(it).kind,'verify');
  assert.equal(review({...it,state:'closed'}).kind,'closed');
  assert.equal(review({...it,body:'No payment amount supplied.'}).kind,'none');
  assert.equal(review({...it,body:'The $250 bounty is withdrawn.'}).kind,'withdrawn');
});
const route='https://github.com/example/project/issues/6';
const simulatedImport=(overrides={})=>({
  issues:[{url:route,title:'A $450 idea',body:'Amount still unverified.',state:'open'}],
  audit:{repo:'example/project',provider:'litescrape',endpoint:'/github/issues',mode:'live',
    status:'completed',preflightVerified:true,runAttempts:1,budgetUsd:0.00015,
    quotedCostUsd:0.00015,actualCostUsd:0.000149,...overrides}
});
async function adapterRoundTrip(output=demoFixture()){
  const catalog={provider:'litescrape',endpoint:'/github/issues',
    price:{type:'PER_CALL',amount:{value:0.00015,currency:'USD'}}};
  const input={bodyType:'json',body:{type:'object',required:['owner','repo'],properties:{
    owner:{type:'string'},repo:{type:'string'},state:{type:'string'},limit:{type:'integer'}
  }}};
  const replies=[
    {items:[catalog],total:1},
    {...catalog,providerName:'Litescrape',method:'POST',input},
    {...catalog,status:'COMPLETED',providerResponse:{httpStatus:200},output,
      billing:{reportedCost:{value:150,currency:'USD',unit:'MICRO_DOLLAR'}}}
  ];
  const calls=[];
  const data=await listIssues({repo:'demo-owner/demo-repository',apiKey:'mock-only',
    live:true,allowPaidRun:true,fetchImpl:async(url,opts)=>{
      calls.push([new URL(url).pathname,JSON.parse(opts.body)]);
      return Response.json(replies.shift());
    }});
  assert.deepEqual(calls.map(c=>c[0]),['/v1/discover/endpoints','/v1/inspect','/v1/run']);
  assert.equal(calls[2][1].maxCost,0.00015);
  assert.equal(calls[2][1].input.body.repo,'demo-repository');
  assert.equal(JSON.stringify(data).includes('mock-only'),false);
  return JSON.parse(JSON.stringify(data));
}
test('a simulated provider response survives export and keeps cost separate from reward',async()=>{
  const [item]=fromMonid(await adapterRoundTrip());
  assert.deepEqual(item.batch.fees,{estimate:150,recorded:150});
  assert.equal(item.batch.prs,1);
  assert.equal(review(item).amount,250);
  assert.ok(item.partial);
});

const prOnly=()=>({issues:[demoFixture().issues[1]],pagination:{has_more:true}});
test('completed empty pages retain their audit, filtered count, pagination and fees',async()=>{
  const exported=await adapterRoundTrip(prOnly());
  const parsed=fromMonidBatch(exported);
  assert.deepEqual(fromMonid(exported),[]);
  assert.deepEqual(parsed,{items:[],offline:false,batch:{count:0,prs:1,hasMore:true,fees:{estimate:150,recorded:150}}});
  for(const value of [null,undefined,0]){
    exported.audit.actualCostUsd=value;
    assert.equal(fromMonidBatch(exported).batch.fees.recorded,value??null);
  }
  exported.audit.quotedCostUsd=null;
  assert.equal(fromMonidBatch(exported).batch.fees,null);
  const empty=await adapterRoundTrip({issues:[],pagination:{has_more:false}});
  assert.equal(fromMonidBatch(empty).batch.prs,0);
  assert.equal(fromMonidBatch(empty).batch.hasMore,false);
  const offline=await listIssues({fixture:prOnly(),fetchImpl:()=>{throw Error('offline only')}});
  assert.equal(fromMonidBatch(offline).offline,true);
  assert.equal(fromMonidBatch(offline).batch.fees,null);
});

test('empty imports still reject missing, incomplete and malformed adapter records',async()=>{
  const valid=await adapterRoundTrip(prOnly());
  for(const patch of [{mode:'live-preflight'},{status:'preflight-only'},{status:'failed'},
    {provider:'unknown'},{endpoint:'/other'},{repo:'bad/repo?x=1'},{repo:null},
    {preflightVerified:false},{runAttempts:0},{candidatesOnly:false},{hasMore:'true'},
    {dropped:null},{dropped:{pullRequest:1}},
    {dropped:{pullRequest:-1,invalid:0,duplicate:0,private:0}},
    {dropped:{pullRequest:100,invalid:1,duplicate:0,private:0}}])
    assert.throws(()=>fromMonidBatch({...valid,audit:{...valid.audit,...patch}}),JSON.stringify(patch));
  for(const data of [{issues:[]},{...valid,audit:null},{...valid,error:'Failed'},
    {...valid,issues:null},{...valid,issues:[null]}])assert.throws(()=>fromMonidBatch(data));
  const offline=await listIssues({fixture:prOnly()});
  for(const patch of [{networkRequests:1},{runAttempts:1},{possibleCharge:true},{status:'completed'}])
    assert.throws(()=>fromMonidBatch({...offline,audit:{...offline.audit,...patch}}));
});
test('batch costs stay separate from the bounty and preserve six decimals',()=>{
  const [item]=fromMonid(simulatedImport());
  assert.deepEqual(item.batch.fees,{estimate:150,recorded:149});
  assert.equal(review(item).amount,450);
  for(const value of [null,undefined,0])assert.equal(fromMonid(simulatedImport({actualCostUsd:value}))[0].batch.fees.recorded,value??null);
});
test('unrelated and malformed receipts are never presented as query charges',()=>{
  for(const edit of [{mode:'offline-fixture'},{repo:'other/repo'},{endpoint:'/other'},
    {provider:'unknown'},{runAttempts:2},{status:'preflight-only'},{preflightVerified:false},
    {budgetUsd:null},{quotedCostUsd:0.000151},{budgetUsd:1},{actualCostUsd:'0.00015'},
    {actualCostUsd:0.0001501},{actualCostUsd:0.001},{actualCostUsd:-1},{actualCostUsd:Infinity}])
    assert.equal(fromMonid(simulatedImport(edit))[0].batch.fees,null,JSON.stringify(edit));
  const mixed=simulatedImport();
  mixed.issues.push({...mixed.issues[0],url:samples[0].url});
  assert.ok(fromMonid(mixed).every(item=>item.batch.fees===null));
});
test('shared pools, first prize and unrelated prices have separate meanings',()=>{
  const check=body=>review({url:route,state:'open',title:'Challenge',body,comments:[]});
  const r=check('Total prize pool: $1,000 USD, 5 winners\n- 1st: $400');
  assert.equal(r.poolTotal,true);assert.equal(r.firstPrize,400);
  assert.equal(r.amount,1000);assert.equal(r.rows.at(-1).tag,'First prize');
  assert.equal(check('$900 total prize pool. First prize is $300.').firstPrize,300);
  assert.equal(check('First prize is $400. A prize pool is shared.').poolTotal,false);
  assert.equal(check('Prize pool: $150. 1st: $100 CAD.').firstPrize,null);
});
test('a prerequisite points to its own repo without inferring live status',()=>{
  const r=review({url:route,state:'open',title:'Bounty $150',body:'This issue is blocked by work on #8011.'});
  assert.equal(r.kind,'terms');assert.equal(r.rows.at(-1).url,'https://github.com/example/project/issues/8011');
  assert.equal(r.rows.at(-1).tag,'Blocker');assert.doesNotMatch(r.rows.at(-1).text,/still open/i);
});
test('currency suffixes, negation and incidental comment quotes',()=>{
  for(const input of ['$40 AUD','$100 CAD','HKD $ 90','-$25','CAD $123.45'])assert.equal(dollars(input),null);
  assert.equal(dollars('$45 CAD or USD 35'),35);
  const it={url:route,state:'open',title:'$100',body:'The bounty has not been withdrawn.'};
  assert.equal(review(it).kind,'verify');
  assert.equal(review({...it,title:'No amount',state:'closed',comments:[{issuer:false,body:'Would you pay $100?'}]}).amount,null);
});
test('the bundled sample is derived from the offline adapter',async()=>{
  const sample=JSON.parse(await readFile(new URL('../monid-example.json',import.meta.url),'utf8'));
  const fresh=await listIssues();delete fresh.audit.observedAt;delete fresh.audit.sources;
  assert.deepEqual(sample,fresh);const [item]=fromMonid(sample);
  assert.equal(item.offline,true);assert.equal(item.batch.prs,1);assert.equal(review(item).amount,250);
});
const issue={html_url:route,title:'A new issue',body:'Bounty $500',user:{id:82},number:6,state:'open',comments:2};
const response=(json)=>({ok:true,json:async()=>json});
const comment=(id,user)=>({issue_url:target(route).api,body:'This bounty is withdrawn',id,user:{id:user}});
test('public refresh reads issue then comments without auth, no extra calls',async()=>{
  let count=0;
  const result=await checkPublic(route,async(url,opts)=>{
    assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,undefined);
    assert.equal(url,target(route).api+(count?'/comments?per_page=100&page=1':''));
    return response(count++?[comment(1,99),comment(2,82)]:issue);
  });
  assert.equal(count,2);assert.equal(review(result).kind,'withdrawn');assert.equal(result.partial,false);
  assert.equal(JSON.stringify(result).includes('user'),false);
});
test('partial comments are disclosed, never inferred to be a confirmed offer',async()=>{
  const partial=await checkPublic(route,async url=>url.endsWith('/6')?response(issue):{ok:false,status:403});
  assert.equal(partial.partial,true);assert.equal(review(partial).rows.at(-1).tag,'Missing context');
  const long=await checkPublic(route,async url=>url.endsWith('/6')?response({...issue,comments:121}):response([comment(2,87)]));
  assert.equal(long.partial,true);assert.equal(review(long).kind,'verify');
  await assert.rejects(checkPublic(route,async()=>response({...issue,pull_request:{}})));
  await assert.rejects(checkPublic(route,async()=>response({...issue,html_url:'https://other.test'})));
});
test('untrusted provider rows reach the local review without opening any website',async()=>{
  const exp=await listIssues({fetchImpl:()=>{throw Error('offline only')}});
  const items=fromMonid(exp);
  assert.equal(items.length,1);assert.equal(items[0].partial,true);assert.equal(exp.audit.networkRequests,0);
});
const html=await readFile(new URL('../Bounty-Desk.html',import.meta.url),'utf8');
test('one embedded application, verified hash, no background payment integration',()=>{
  const js=html.match(/<script>([\s\S]+)<\/script>/)[1];
  assert.ok(html.includes(createHash('sha256').update(js).digest('base64')));
  assert.match(html,/connect-src https:\/\/api\.github\.com;/);
  assert.doesNotMatch(html,/MONID_API_KEY|api\.monid\.ai\/v1|https:\/\/www.creem.io|monid_live_|[CDE]:[\\\/]Users[\\\/]/i);
});
test('real OpenUI render, four choices, bilingual UI, changed DSL, copy and import',async t=>{
  const errors=[],fetches=[],copy=[],vc=new VirtualConsole();
  vc.on('jsdomError',e=>errors.push(e.message));vc.on('error',(...a)=>errors.push(String(a[0])));
  const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.structuredClone=structuredClone;
    w.fetch=async url=>{fetches.push(url);return response({...issue,comments:0})};
    Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async s=>copy.push(s)}});
  }});
  t.after(()=>dom.window.close());
  const d=dom.window.document,$=s=>d.querySelector(s),all=s=>Array.from(d.querySelectorAll(s));
  const click=async el=>{assert.ok(el);el.click();await wait(42)};
  await wait(155);
  assert.equal(all('.card').length,4);assert.equal(all('.proof').length,3);
  assert.equal($('.verdict').dataset.verdict,'withdrawn');
  await click($('.switch button'));assert.equal(all('.proof').length,1);
  assert.equal($('.verdict').dataset.verdict,'listing');assert.doesNotMatch($('pre').textContent,/NextStep/);
  await click($('.action'));assert.equal(all('.proof').length,3);
  for(const [i,state] of ['withdrawn','suggestion','pool','terms'].entries()){
    await click(all('.card')[i]);assert.equal($('.verdict').dataset.verdict,state);
    assert.match($('pre').textContent,/ReviewSheet/);assert.match($('pre').textContent,/NextStep/);
    if(i===1)await click($('.subtle'));
  }
  assert.equal(copy.length,1);assert.match(copy[0],/criteria/);
  await click($('.end button'));assert.match($('.verdict h2').textContent,/条件/);
  await click($('.local button'));assert.equal($('.focus').dataset.intent,'blockers');
  assert.equal($('.figure'),null);assert.match($('.proof').textContent,/前置任务/);
  const set=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set;
  async function ask(text){
    const q=$('.local input');set.call(q,text);
    q.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await wait(35);await click($('.local button'));
  }
  await ask('谁给的钱？');assert.equal($('.focus').dataset.intent,'money');
  assert.ok($('.figure'));assert.equal($('.next'),null);
  await click(all('.card')[1]);await ask('怎么问对方？');assert.equal($('.focus').dataset.intent,'ask');
  assert.equal($('.report').children[1].className,'next');assert.ok($('.subtle'));
  await ask('🕊️ <img onerror=bad()>');assert.equal($('.focus').dataset.intent,'all');
  assert.doesNotMatch($('pre').textContent,/onerror/);assert.equal(fetches.length,0);
  await click($('.focus button'));assert.equal($('.focus'),null);
  await click(all('.card')[3]);
  await click($('.end button'));assert.match($('.verdict h2').textContent,/conditions/);
  await click(all('.end button')[1]);await click($('.about button'));
  assert.match($('.batch').textContent,/PRs filtered out: 1/);
  assert.equal(all('article a').length,0);assert.equal($('article .subtle'),null);
  assert.equal($('article .foot button'),null);assert.equal(fetches.length,0);
  assert.match($('.figure').textContent,/\$250/);
  const mock=await listIssues();mock.issues[0].title='<img src=x onerror=bad()> " NextStep(true)';
  const file=$('input[type=file]');
  Object.defineProperty(file,'files',{value:[{size:520,text:async()=>JSON.stringify(mock)}]});
  file.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await wait(70);
  assert.equal(all('.card').length,5);assert.equal($('.card img'),null);
  assert.match($('.card strong').textContent,/NextStep/);assert.doesNotMatch($('pre').textContent,/onerror/);
  assert.equal($('.fees'),null);
  const importFile=async data=>{
    file.files[0].text=async()=>JSON.stringify(data);
    file.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await wait(75);
  };
  await importFile(simulatedImport());
  assert.deepEqual(all('.fees strong').map(el=>el.textContent),['US$0.000150','US$0.000149']);
  assert.match($('.fees small').textContent,/not been verified/);
  assert.match($('.figure').textContent,/\$450/);
  await click($('.end button'));
  await importFile(simulatedImport({actualCostUsd:null}));
  assert.match($('.fees').textContent,/报告费用未知/);
  await importFile(simulatedImport({repo:'different/project'}));
  assert.equal($('.fees'),null);assert.match($('.batch').textContent,/费用未知/);
  await click($('.end button'));
  await importFile(simulatedImport({actualCostUsd:0}));
  assert.equal(all('.fees strong')[1].textContent,'US$0.000000');
  await importFile(await adapterRoundTrip());
  assert.match($('.bar').textContent,/unverified/);
  assert.match($('.batch').textContent,/PRs filtered out: 1/);
  assert.deepEqual(all('.fees strong').map(el=>el.textContent),['US$0.000150','US$0.000150']);
  assert.match($('.figure').textContent,/\$250/);
  assert.equal(fetches.length,0);
  const input=$('.field input');
  set.call(input,route);input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await wait(30);
  await click($('button[type=submit]'));assert.equal(fetches.length,1);
  assert.equal($('.verdict').dataset.verdict,'verify');assert.equal($('.bar a').href,route);
  assert.deepEqual(errors,[]);
});

test('empty imports render their own summary and recover without stale evidence or network calls',async t=>{
  const errors=[],fetches=[],vc=new VirtualConsole();
  vc.on('jsdomError',e=>errors.push(e.message));vc.on('error',(...a)=>errors.push(String(a[0])));
  const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.structuredClone=structuredClone;
    w.fetch=async url=>{fetches.push(url);throw Error('Unexpected network request')};
  }});
  t.after(()=>dom.window.close());
  const d=dom.window.document,$=s=>d.querySelector(s),all=s=>Array.from(d.querySelectorAll(s));
  const click=async el=>{assert.ok(el);el.click();await wait(50)};
  await wait(160);
  const file=$('input[type=file]'), upload={size:1800,text:async()=>''};
  Object.defineProperty(file,'files',{value:[upload]});
  const importFile=async data=>{
    upload.text=async()=>JSON.stringify(data);
    file.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await wait(80);
  };
  const empty=await adapterRoundTrip(prOnly());
  await click($('.local button'));assert.ok($('.focus'));
  await importFile(empty);
  assert.ok($('.empty-import'));assert.match($('.bar').textContent,/unverified/);
  assert.match($('.batch').textContent,/0 issues.*PRs filtered out: 1.*More pages available/);
  assert.deepEqual(all('.fees strong').map(el=>el.textContent),['US$0.000150','US$0.000150']);
  assert.match($('.fees small').textContent,/not been verified/);
  assert.equal($('article .proof, article .figure, article .questions, article .report, article .foot, article a'),null);
  assert.equal($('.card[aria-pressed=true]'),null);
  assert.ok(all('.switch button').every(el=>el.disabled));
  assert.match($('.empty-import').textContent,/No additional page was requested/);
  await click(all('.card')[1]);
  assert.equal($('.empty-import'),null);assert.equal($('.batch'),null);
  assert.equal($('.verdict').dataset.verdict,'suggestion');assert.equal($('.focus'),null);
  assert.ok(all('.switch button').every(el=>!el.disabled));
  await importFile(empty);await click($('.cases>.plain'));
  assert.equal($('.verdict').dataset.verdict,'withdrawn');assert.equal($('.batch'),null);
  assert.equal($('.empty-import'),null);
  await importFile({...empty,audit:{...empty.audit,actualCostUsd:null,hasMore:false}});
  assert.equal(all('.fees strong')[1].textContent,'Unknown');
  assert.match($('.batch').textContent,/No more pages reported/);
  await click($('.end button'));
  assert.match($('.empty-import h2').textContent,/本页没有可复核/);
  assert.equal(all('.fees strong')[1].textContent,'未知');
  await importFile({...empty,audit:{...empty.audit,quotedCostUsd:null,actualCostUsd:null}});
  assert.equal($('.fees'),null);assert.match($('.batch').textContent,/费用未知/);
  assert.doesNotMatch($('.batch').textContent,/US\$0\.000000/);
  await importFile({issues:[]});assert.ok($('[role=alert]'));assert.ok($('.empty-import'));
  assert.equal($('article .proof'),null);
  const offline=await listIssues({fixture:prOnly()});
  await importFile(offline);assert.equal($('[role=alert]'),null);
  assert.match($('.bar').textContent,/模拟/);assert.match($('.batch').textContent,/模拟，无接口调用/);
  assert.equal($('.fees'),null);
  await click($('.empty-import button'));assert.equal($('.verdict').dataset.verdict,'withdrawn');
  assert.equal($('.batch'),null);
  await importFile(await listIssues());
  assert.equal($('.empty-import'),null);assert.equal(all('.card').length,5);
  assert.match($('.figure').textContent,/\$250/);
  assert.deepEqual(fetches,[]);assert.deepEqual(errors,[]);
});
