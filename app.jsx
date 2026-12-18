import React, {createContext, useContext, useState, useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {Renderer,defineComponent,createLibrary} from '@openuidev/react-lang';
import {z} from 'zod/v4';
import {samples} from './samples.mjs';
import example from './monid-example.json';
import {cn, cnTitles, cnEvidence} from './copy.mjs';
import {checkPublic,fromMonidBatch,review,target,usd} from './review.mjs';
import {classifyIntent} from './intent.mjs';

const ctx=createContext();
const icons={arrow:'M4 12H20 M14 6L20 12L14 18',out:'M5 19L19 5M6 5H19V18',down:'M5 9L12 16L19 9',
  file:'M5 3H14L19 8V21H5ZM14 3V9H19M9 13H15M9 17H14',
  circle:'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12ZM8 12H16',
  add:'M4 12H20M12 4V20', check:'M4 12L10 18L20 6',
  inspect:'M16 16L21 21M18 10A8 8 0 1 1 2 10A8 8 0 1 1 18 10ZM7 10L9 12L13 8',
  close:'M5 5L19 19M5 19L19 5',copy:'M9 8H20V21H9ZM4 16V3H15',link:'M9 15L15 9M7 10L4 13A5 5 0 1 0 11 20L14 17M10 7L13 4A5 5 0 1 1 20 11L17 14',
  globe:'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12ZM3 12H21M12 3C6 8 6 16 12 21M12 3C18 8 18 16 12 21',
  cloud:'M6 17A5 5 0 0 1 6 7A7 7 0 0 1 19 10A4 4 0 0 1 19 18M9 15L12 12L15 15M12 12V22',
  history:'M3 10A9 9 0 1 1 4 17M3 4V10H9M12 7V12L16 14'};
function Icon({name,size=16}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>}
const en=(e,c)=>e, zh=(e,c)=>c;
const L=(lang,issue)=>lang===zh&&issue.source==='snapshot'?cnTitles[target(issue.url).id]:issue.title;
const words=(lang,r)=>lang===zh?cn[r.kind]:[r.label,r.action,r.headline,r.why,r.next];
function Link({url,children}){return <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{children}<Icon name="out" size={13}/></a>}

const Verdict=defineComponent({name:'Verdict',description:'A rule outcome, never a payment confirmation.',
  props:z.object({stage:z.enum(['checked','listing'])}),component:({props})=>{
    const {r,t}=useContext(ctx), full=props.stage==='checked';
    const [label,action,headline,why]=words(t,r);
    return <div className={'verdict '+(full?r.kind:'neutral')} data-verdict={full?r.kind:'listing'}>
      <div className="stamp"><span className="dot"/>{full?label:t('Listing only','仅看原帖')}</div>
      <h2>{full?headline:t('What the listing says','原帖怎么说')}</h2>
      <p>{full?why:t('No status, follow-up or eligibility checks in this view.','当前视图尚未核对状态、后续讨论和资格条件。')}</p>
    </div>
  }});
const Amount=defineComponent({name:'Amount',description:'Recorded figure with provenance, never booked as earnings.',
  props:z.object({origin:z.enum(['comment','pool','listing','none'])}),component:({props})=>{
    const {r,t}=useContext(ctx), origin=props.origin;
    return <div className="figure"><div><span className="over">{({listing:t('In the listing','原帖所列'),comment:t('In a comment','评论提议'),pool:t('Prize pool','总奖池'),none:t('Posted price','原帖价格')})[origin]}</span>
      <b className={origin==='listing'&&r.kind==='withdrawn'&&r.checked?'strike':''}>{origin==='none'?'—':usd(r.amount)}</b></div>
      <span className="divider"><Icon name="arrow" size={20}/></span>
      <div><span className="over">{t('Confirmed income','确认收入')}</span><b>{t('None shown','未见凭据')}</b></div></div>
  }});
const Evidence=defineComponent({name:'Evidence',description:'One cited evidence row by checked, local index.',
  props:z.object({index:z.number(),position:z.number()}),component:({props})=>{
    const {r,t}=useContext(ctx), row=r.rows[props.index];
    if(!row)return null;
    const [tag,explain]=cnEvidence[row.tag]||[];
    return <div className="proof"><div className="index">{String(props.position).padStart(2,'0')}</div><div className="what">
      {r.offline?<strong>{t('Simulated · ','模拟 · ')}{t(row.tag,tag)}</strong>:<Link url={row.url}>{t(row.tag,tag)}</Link>}{row.date&&<time>{row.date}</time>}
      <div>{t(row.text,explain?.({...r,price:usd(r.amount),firstPrizeText:usd(r.firstPrize)}))}</div></div></div>
  }});
const NextStep=defineComponent({name:'NextStep',description:'Human follow-up. Never sends a message.',
  props:z.object({copy:z.boolean()}),component:({props})=>{
    const {r,t}=useContext(ctx), message=words(t,r)[4]; const [copied,set]=useState('');
    async function copy(){try{await navigator.clipboard.writeText(message);set(t('Copied','已复制'))}catch{set(t('Select the text above to copy.','请手动选择上方文字复制。'))}}
    return <div className="next"><div>{props.copy?t('Question to ask','可询问的问题'):t('Next step','下一步')}</div>
      <p>{r.offline?t('This example is fictional. No follow-up is needed.','这是模拟案例，无需联系任何人。'):message}</p>{props.copy&&<button className="subtle" onClick={copy}><Icon name="copy"/>{copied||t('Copy question','复制问题')}</button>}</div>
  }});
const ReviewSheet=defineComponent({name:'ReviewSheet',description:'The ordered checks that apply to this issue.',
  props:z.object({items:z.array(z.union([Verdict.ref,Amount.ref,Evidence.ref,NextStep.ref]))}),
  component:({props,renderNode})=><section className="report">{renderNode(props.items)}</section>});
const library=createLibrary({root:'ReviewSheet',components:[ReviewSheet,Verdict,Amount,Evidence,NextStep]});

// The rules choose and compose UI primitives, never inject user or provider text into the grammar.
function program(r,checked,focus){
  const nodes=['Verdict("'+(checked?'checked':'listing')+'")'];
  const amount='Amount("'+(checked&&r.kind==='suggestion'?'comment':r.quote==null?'none':checked&&r.poolTotal?'pool':'listing')+'")';
  const next='NextStep('+(!r.offline&&['suggestion','verify','none'].includes(r.kind))+')';
  if(!checked||focus==='all'||focus==='money')nodes.push(amount);
  if(checked&&focus==='ask')nodes.push(next);
  const indices=r.rows.map((_,i)=>i);
  const warnings=indices.filter(i=>!['Listing','Missing context'].includes(r.rows[i].tag));
  let order=checked?indices:[0];
  if(checked&&(focus==='blockers'||focus==='ask')){
    order=warnings.length?warnings:[0];
    order=order.concat(indices.filter(i=>r.rows[i].tag==='Missing context'));
  }
  order.forEach((i,j)=>nodes.push('Evidence('+i+', '+(j+1)+')'));
  if(checked&&(focus==='all'||focus==='blockers'))nodes.push(next);
  return 'root = ReviewSheet(['+nodes.map((_,i)=>'item'+i).join(', ')+'])\n'+nodes.map((s,i)=>'item'+i+' = '+s).join('\n');
}
function Card({issue,t,onPick,active,checked}){
  const r=review(issue), w=words(t,r);
  return <button className={'card '+(checked?r.kind:'neutral')} aria-pressed={active} onClick={onPick}>
    <span className="eyebrow"><span>{r.repo} <b>#{r.id}</b></span><span className="price">{usd(checked?r.amount:r.quote)}</span></span>
    <strong>{L(t,issue)}</strong><span className="status"><span className="dot"/>{checked?w[0]:t('Unchecked','未核对')}</span>
    {active&&<Icon name="arrow" size={18}/>}</button>
}
function BatchInfo({batch,offline,t}){
  const {count,prs,hasMore,fees}=batch;
  const money=units=>units==null?t('Unknown','未知'):'US$'+(units/1e6).toFixed(6);
  return <section className="batch" aria-label={t('Import details','导入详情')}>
    <div><b>{t('File summary','文件摘要')}</b> · {count}{count===1?t(' issue',' 条任务'):t(' issues',' 条任务')}
      {prs!=null&&t(' · PRs filtered out: ',' · 已过滤合并请求 ')+prs}
      {hasMore?t(' · More pages available',' · 还有未读取的页面'):count===0&&t(' · No more pages reported',' · 文件未报告更多页面')}
      {offline&&t(' · Simulated, no API call',' · 模拟，无接口调用')}</div>
    {!offline&&(fees?<div className="fees">
      <div>{t('Batch estimate','本批预估费')}<strong>{money(fees.estimate)}</strong></div>
      <div>{t('Reported cost','报告费用')}<strong>{money(fees.recorded)}</strong></div>
      <small>{t('Monid query cost from this file. Billing has not been verified.','费用来自导入文件，仅指本批 Monid 查询，账单未经核验。')}</small>
    </div>:<small>{t('Query cost unknown. No matching cost record in this file.','查询费用未知。导入文件中没有相符的费用记录。')}</small>)}
  </section>;
}
function App(){
  const [ch,setCh]=useState(false), t=ch?zh:en;
  const [added,setAdded]=useState([]), [pick,setPick]=useState(samples[0]), [checked,show]=useState(true);
  const [emptyImport,setEmptyImport]=useState(null);
  const [message,setMessage]=useState(''),[value,setValue]=useState(''),[busy,setBusy]=useState(false),[visible,setVisible]=useState(false);
  const file=useRef(null);
  const [question,setQuestion]=useState(''),[focus,setFocus]=useState('');
  const r=pick?{...review(pick),checked}:null, dsl=r?program(r,checked,focus||'all'):'';
  const exampleQuestion=t('What could stop me from starting?','能直接开工吗？');
  const intentLabels={money:t('Money & source','金额与来源'),blockers:t('Conditions & changes','条件与变更'),ask:t('Next step','下一步'),all:t('No clear match · Full review','意图不确定，展示全部证据')};
  function resetFocus(){setFocus('');setQuestion('')}
  function askQuestion(e){
    e.preventDefault();
    const q=question.trim()||exampleQuestion;
    setQuestion(q);setFocus(classifyIntent(q));
  }
  function choose(i){setPick(i);setEmptyImport(null);setMessage('');setVisible(false);}
  function importBatch(data){
    const imported=fromMonidBatch(data), {items}=imported;
    setAdded(items);choose(items[0]??null);show(true);
    if(!items.length){resetFocus();setEmptyImport(imported);}
  }
  async function inspect(url){
    if(busy)return;
    setMessage(''); setBusy(true);
    try{const live=await checkPublic(url);setAdded(a=>[live,...a.filter(e=>e.url!==live.url)].slice(0,100));choose(live);show(true);setValue('')}
    catch(e){setMessage(t(e.message||'Unable to check this issue.','无法读取。请核对公开 GitHub issue 链接和网络，稍后再试。'))}
    finally{setBusy(false)}
  }
  async function load(e){
    const f=e.target.files?.[0];if(!f)return;
    e.target.value='';
    try{if(f.size>2*1024*1024)throw Error('File too large');
      importBatch(JSON.parse((await f.text()).replace(/^\uFEFF/,'')));
    }catch{setMessage(t('Choose a Monid export with up to 100 public issues, up to 2 MB. Empty exports need a completed adapter audit.','请选用最多含 100 条公开任务的 Monid 导出文件，上限 2 MB。空结果须有完整的适配器完成记录。'))}
  }
  const topLabel=pick?.source==='snapshot'?t('Case file · 16 Dec 2026','样例记录 · 2026 年 12 月 16 日'):
    pick?.source==='github'?t('GitHub · fetched now','GitHub · 本次读取'):(pick?.offline||emptyImport?.offline)?t('Local fixture · simulated','本地模拟数据'):t('Imported file · unverified','导入文件 · 未认证');
  return <div lang={ch?'zh-CN':'en'}>
    <header><div className="wrap nav">
      <div className="brand"><span className="logo"><Icon name="inspect" size={23}/></span>Bounty Desk</div>
      <div className="end"><button className="plain" onClick={()=>setCh(!ch)}><Icon name="globe"/>{ch?'English':'中文'}</button>
      <button className="plain" onClick={()=>setVisible(!visible)} aria-expanded={visible}>{t('How it works','使用说明')}<Icon name={visible?'close':'down'}/></button></div></div>
    </header>
    <main className="wrap">
    {visible&&<section className="about"><div><b>{t('Ask about a case','如何提问')}</b><p>{t('Try “Who offered the money?” or “What should I ask?” A small local classifier selects an OpenUI view. Rules flag amounts, changes and restrictions. Review the sources. No model can confirm payment or your eligibility here.','试试“谁给的钱？”或“怎么问对方？”。本地分类模型根据问题选择 OpenUI 视图。规则标注金额、变更与限制。请核对原帖，工具无法确认收款或个人资格。')}</p></div>
    <div><b>{t('Data stays in this tab','数据边界')}</b><p>{t('Cases are dated summaries. Only Check issue or Refresh calls public GitHub, without a token. Large threads use the last page only. Linked policies are manually checked for examples only. Imports replace the local list. No posting or storage.','样例是标注日期的摘要。仅在检查或刷新时匿名读取公开 GitHub 数据。长讨论只取末页，外链政策只在示例中人工核对。导入替换当前列表，无外发消息或持久保存。')}</p></div>
    <div><b>{t('Bring a Monid export','如何导入 Monid 数据')}</b><p>{t('Import JSON produced by source/monid.mjs. The offline sample replaces the session list with synthetic data. This page cannot spend credits.','导入 source/monid.mjs 生成的 JSON。离线演示会用模拟数据替换临时列表。网页不会消耗额度。')}</p><button type="button" className="subtle" disabled={busy} onClick={()=>importBatch(example)}>{t('Try offline import','试用离线导入')}<Icon name="arrow"/></button></div></section>}
    <section className="intro">
      <div className="over"><i/> {t('Open source   /   Review desk','开源任务   /   人工复核')}</div>
      <h1>{t('Is the bounty still open?','悬赏还有效吗？')}</h1>
      <p>{t('Check who offered the money, what changed and what to ask before you start.','先看谁提出了金额、后来发生了什么，再决定是否开工。')}</p>
    </section>
    <form onSubmit={e=>{e.preventDefault();inspect(value)}}><label className="field"><Icon name="link" size={19}/>
      <input type="text" autoComplete="off" spellCheck={false} placeholder={t('Paste a public GitHub issue URL','粘贴公开 GitHub issue 链接')} aria-label={t('Public GitHub issue URL','公开 issue 链接')} value={value} onChange={e=>setValue(e.target.value)}/></label>
      <button type="submit" className="primary" disabled={busy||!value.trim()}>{busy?t('Checking…','检查中…'):t('Check issue','检查任务')}<Icon name="arrow" size={18}/></button>
      <button type="button" className="import" disabled={busy} onClick={()=>file.current.click()}><Icon name="cloud" size={18}/>{t('Import Monid JSON','导入 Monid JSON')}</button>
      <input ref={file} hidden type="file" accept="application/json,.json" onChange={load}/></form>
    {message&&<div role="alert">{message}</div>}
    <div className="toolbar"><h2>{added.length||emptyImport?t('Review queue','核对列表'):t('Four public cases','四个公开案例')}</h2>
      <div className="switch"><button disabled={!pick} onClick={()=>{resetFocus();show(false)}} aria-pressed={!checked}>{t('Listing only','仅看原帖')}</button>
      <button disabled={!pick} onClick={()=>show(true)} aria-pressed={checked}>{t('With checks','核对之后')}</button></div></div>
    <div className="columns">
      <aside><div className="cases">
        {added.map(i=><Card key={'a'+i.url} issue={i} active={pick===i} t={t} checked={checked} onPick={()=>choose(i)}/>)}
        {(added.length>0||emptyImport)&&<button className="plain" onClick={()=>{setAdded([]);choose(samples[0])}}><Icon name="close"/>{t('Clear session list','清空临时列表')}</button>}
        {samples.map(i=><Card key={i.url} issue={i} active={pick===i} t={t} checked={checked} onPick={()=>choose(i)}/>)}
      </div></aside>
      <article aria-live="polite">
        {emptyImport?<>
          <div className="bar"><strong>{t('Empty import','空批次导入')}</strong><span>{topLabel}</span></div>
          <BatchInfo batch={emptyImport.batch} offline={emptyImport.offline} t={t}/>
          <section className="verdict neutral empty-import">
            <h2>{t('No issues to review on this page','本页没有可复核的任务')}</h2>
            <p>{t('The imported page contains no retained issues. See the filtered counts above. No additional page was requested.','导入页没有保留下来的任务，过滤数量见上方摘要。未请求其他页面。')}</p>
            <button className="subtle" onClick={()=>{setAdded([]);choose(samples[0])}}>{t('Return to case files','返回公开案例')}<Icon name="arrow"/></button>
          </section>
        </>:pick&&<>
        <div className="bar">{pick.offline?<strong>{t('Example #','模拟记录 #')+r.id}</strong>:<Link url={r.url}>{r.repo+' #'+r.id}</Link>}<span>{topLabel}</span></div>
        {pick.batch&&<BatchInfo batch={pick.batch} offline={pick.offline} t={t}/>}
        {checked&&<div className="questions">
          <form className="local" onSubmit={askQuestion}>
            <label className="field"><Icon name="inspect" size={16}/><input type="text" aria-label={t('Ask about this issue','询问当前任务')} autoComplete="off" spellCheck={false} placeholder={exampleQuestion} maxLength={180} value={question} onChange={e=>{setQuestion(e.target.value);setFocus('')}}/></label>
            <button type="submit">{t('Ask locally','本地提问')}<Icon name="arrow" size={15}/></button>
          </form>
          {focus&&<div className="focus" data-intent={focus}><span>{intentLabels[focus]}</span><button onClick={resetFocus}>{t('Full review','全部证据')}<Icon name="close" size={14}/></button></div>}
        </div>}
        <ctx.Provider value={{r,t}}>
          <Renderer key={r.url+pick.source+checked+ch+focus} library={library} response={dsl} isStreaming={false} />
        </ctx.Provider>
        {!checked&&<button className="primary action" onClick={()=>show(true)}>{t('Check the evidence','核对证据')} <Icon name="arrow"/></button>}
        <div className="foot"><details><summary>{t('OpenUI source','OpenUI 指令')}</summary><pre>{dsl}</pre></details>
        {!pick.offline&&<button disabled={busy} className="plain" onClick={()=>inspect(pick.url)}><Icon name="history"/>{t('Refresh from GitHub','从 GitHub 刷新')}</button>}</div>
        </>}
      </article>
    </div>
    <footer><span>{t('Dated examples · No private account access · No messages sent','标注日期的公开案例 · 不读取私人账户 · 不代发消息')}</span><span>OpenUI Lang  /  1.3.0</span></footer>
    </main></div>
}
createRoot(document.getElementById('app')).render(<App/>);
