// All network data is untrusted. Only constructed public GitHub URLs leave this module.
export function target(input){
  const m=String(input).trim().match(/^https:\/\/github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/([a-z\d_][a-z\d._-]{0,99})\/issues\/([1-9]\d{0,9})\/?$/i);
  if(!m) throw Error('Enter a public GitHub issue URL ending in /issues/123.');
  const repo=m[1]+'/'+m[2], id=m[3];
  return {repo,id,url:'https://github.com/'+repo+'/issues/'+id,api:'https://api.github.com/repos/'+repo+'/issues/'+id};
}
export function dollars(text=''){
  const m=String(text)
    .replace(/\b(?:CAD|AUD|NZD|HKD|SGD|MXN|EUR|CNY)\s*\$\s*[\d.,]+|\$\s*[\d.,]+\s*(?:CAD|AUD|NZD|HKD|SGD|MXN|EUR|CNY)\b/gi,' ')
    .match(/(?:\bUSD\s*\$?|(?<![\w$−-])(?:US)?\$)\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d.,]\d|[\w])/i);
  if(!m)return null;
  const n=Number(m[1].replaceAll(',','')+(m[2]||''));
  return n>0&&Number.isFinite(n)&&n<=1e9?n:null;
}
const clean=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
export const usd=n=>n==null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2,minimumFractionDigits:0}).format(n);
// Import receipts are assertions in a local file, never proof of a charge or payment.
// US$0.000150 must not be rounded to the US$0.00 used for a zero fee.
function microDollars(value){
  if(!Number.isFinite(value)||value<0||Object.is(value,-0)||value>0.001)return null;
  const units=Math.round(value*1e6);
  return units/1e6===value?units:null;
}
function reportedFees({issues,audit}){
  if(audit?.mode!=='live'||audit.status!=='completed'||audit.runAttempts!==1||
    audit.preflightVerified!==true||audit.provider!=='litescrape'||audit.endpoint!=='/github/issues'||
    typeof audit.repo!=='string'||!issues.every(i=>target(i?.url).repo.toLowerCase()===audit.repo.toLowerCase()))return null;
  const estimate=microDollars(audit.quotedCostUsd), recorded=microDollars(audit.actualCostUsd);
  const budget=microDollars(audit.budgetUsd);
  if(budget===null||estimate===null||estimate>budget||(recorded!==null&&recorded>budget)||
    (recorded===null&&audit.actualCostUsd!=null))return null;
  return {estimate,recorded};
}
function validateEmptyImport(data){
  const a=data.audit, counts=['pullRequest','invalid','duplicate','private'];
  if(data.error!=null||!a||a.provider!=='litescrape'||a.endpoint!=='/github/issues'||
    typeof a.repo!=='string'||a.candidatesOnly!==true||typeof a.hasMore!=='boolean'||
    !a.dropped||counts.some(k=>!Number.isInteger(a.dropped[k])||a.dropped[k]<0||a.dropped[k]>100)||
    counts.reduce((n,k)=>n+a.dropped[k],0)>100||
    !(a.mode==='live'&&a.status==='completed'&&a.preflightVerified===true&&a.runAttempts===1||
      a.mode==='offline-fixture'&&a.status==='synthetic-demo'&&a.runAttempts===0&&a.networkRequests===0&&a.possibleCharge===false))
    throw Error('An empty export needs a completed adapter audit.');
  target('https://github.com/'+a.repo+'/issues/1');
}
export function fromMonidBatch(data){
  if(!Array.isArray(data?.issues)||data.issues.length>100)throw Error('Choose an export with up to 100 public GitHub issues.');
  if(!data.issues.length)validateEmptyImport(data);
  const seen=new Set();
  const offline=data.audit?.mode==='offline-fixture';
  const excluded=data.audit?.dropped?.pullRequest;
  const batch={count:data.issues.length,prs:Number.isInteger(excluded)&&excluded>=0&&excluded<=100?excluded:null,hasMore:data.audit?.hasMore===true,fees:reportedFees(data)};
  const items=data.issues.map(item=>{
    const t=target(item?.url);
    if(seen.has(t.url.toLowerCase()))throw Error('Duplicate issue in export.');
    seen.add(t.url.toLowerCase());
    if(!['open','closed'].includes(item.state)||!clean(item.title,170)||item.pull_request||item.is_pull_request||item.private||item.repository?.private||item.visibility==='private')throw Error('An entry is not a valid public GitHub issue.');
    return {url:t.url,title:clean(item.title,170),state:item.state,body:clean(item.body,65536),
      updatedAt:clean(item.updatedAt,32),source:'import',comments:[],partial:true,offline,batch};
  });
  return {items,batch,offline};
}
// Keep the existing issue-array API for callers that do not need an empty batch summary.
export function fromMonid(data){return fromMonidBatch(data).items;}
const withdrawn=/\b(?:bount(?:y|ies)(?:\s+\w+){0,6}\s+(?:withdrawn|cancelled|canceled|revoked)|bounty (?:program|programme) (?:has )?ended|no bounty will be paid|(?:withdrawing|withdrawn|cancelling|canceling) (?:this |the )?bounty)\b/i;
function hasWithdrawal(text){
  return String(text).split(/[\n.!?]+/).some(s=>withdrawn.test(s)&&!/\b(?:not|never|isn't|wasn't|hasn't|hasn’t)\s+(?:been\s+)?(?:withdrawn|cancelled|canceled|revoked|ended)\b/i.test(s));
}
export const details = {
  withdrawn:['Withdrawn','Skip','The offer was withdrawn.','The listing still shows an amount, but the withdrawal takes priority.','Keep this out of your work queue.'],
  closed:['Closed','Skip','The issue is closed.','A closed issue can still display an old reward. The payment outcome is unknown.','Check the original issue before considering any follow-up.'],
  pool:['Prize pool','Contest','A prize pool is shared.','Judges pick the winners. A contribution can qualify and earn nothing.','Check eligibility, judging and delivery dates before entering.'],
  terms:['Eligibility','Hold','Check the conditions first.','The listing has a prerequisite or an eligibility rule.','Read the terms and check the prerequisite before starting.'],
  suggestion:['Suggested','Ask','A contributor suggested this price.','The original issue does not specify a reward. No approval is established by the comment.','What amount, acceptance criteria and payment method would the project owner approve in writing?'],
  verify:['Unverified','Review','The amount needs confirmation.','An open issue and a dollar figure do not establish a payable assignment.','Is funding still available, who may claim it, and which acceptance test triggers payment?'],
  none:['No offer','Review','No dollar offer found.','There is no clear USD figure in the issue text checked.','Is there an approved, funded scope for this issue?']
};
export function review(issue){
  const t=target(issue.url), text=issue.title+'\n'+issue.body, quote=dollars(text);
  const comments=issue.comments||[];
  const revoke=comments.find(c=>c.issuer&&hasWithdrawal(c.body));
  const third=comments.find(c=>!c.issuer&&dollars(c.body)&&/\b(?:would|consider|propos\w*|asking|seeking|requested|quote|can you|could)\b/i.test(c.body));
  const kind=(revoke||hasWithdrawal(text))?'withdrawn':issue.state==='closed'?'closed':
    /\b(?:prize pool|prize money|top \d+ winners|winners? share|judg(?:ing|es) (?:the )?(?:entries|submissions))\b/i.test(text)?'pool':
    (issue.policy||issue.dependency||/\b(?:blocked by|citizens? only|must be (?:a )?(?:u\.?s\.? )?citizen|not eligible|eligibility requirements)\b/i.test(text))?'terms':
    quote==null&&third?'suggestion':quote==null?'none':'verify';
  const [label,action,headline,why,next]=details[kind];
  const amount=quote??(kind==='suggestion'?dollars(third.body):null);
  const poolTotal=kind==='pool'&&quote!=null&&(
    dollars(text.match(/(?:USD\s*|(?:US)?\$)\s*[\d.,]+(?:\s+USD)?\s+(?:total\s+)?prize pool\b/i)?.[0])===quote||
    dollars(text.match(/\bprize pool\s*(?::|of|is)\s*(?:USD\s*|(?:US)?\$)\s*[\d.,]+/i)?.[0])===quote);
  const firstPrize=kind==='pool'?dollars(text.match(/\b(?:1st(?: place)?|first (?:place|prize))\s*(?::|is|[-–—])\s*(?:USD\s*|(?:US)?\$)\s*[\d.,]+(?:\s+[A-Z]{3}\b)?/i)?.[0]):null;
  const blockedBy=text.match(/\bblocked by\s+(?:work on\s+)?#([1-9]\d{0,9})\b/i)?.[1]||null;
  const rows=[];
  function add(tag,text,url,date=''){rows.push({tag,text,url,date});}
  add('Listing',quote?('The issue mentions '+usd(quote)+(poolTotal?' in total prize money.':'.')):'No USD amount found in the original issue.',t.url);
  if(revoke)add('Author update','The issue author withdrew the bounty.',revoke.url,revoke.date);
  else if(kind==='withdrawn')add('Withdrawal','The listing includes withdrawal language. Verify the wording in context.',t.url);
  if(issue.state==='closed')add('Status','GitHub marks the issue closed.',t.url,issue.closedAt?.slice(0,10));
  if(kind==='suggestion')add('Contributor','A comment asks about '+usd(amount)+'. The commenter is not the issue author or a verified funder in this check.',third.url,third.date);
  if(kind==='pool'&&issue.award)add('Award rules','Up to five winners. First place is '+usd(issue.award)+', at most one prize per person.',t.url);
  else if(firstPrize)add('First prize','The listing gives '+usd(firstPrize)+' for first place. Check the full judging rules.',t.url);
  if(kind==='pool'&&issue.endDate)add('Timing','Entries close '+issue.endDate+'. Judging follows. No payout date is guaranteed.',t.url);
  if(issue.dependency)add('Dependency','The prerequisite in #8011 was still open at the time of review.',issue.dependency.url);
  else if(blockedBy&&blockedBy!==t.id)add('Blocker','The listing cites #'+blockedBy+' as a prerequisite. Open it to check its status.','https://github.com/'+t.repo+'/issues/'+blockedBy);
  if(issue.policy?.citizenship)add('Eligibility','Section 1.1 requires U.S. citizenship. No personal status is inferred.',issue.policy.url);
  if(issue.partial&&!issue.offline)add('Missing context','Comments are incomplete or unavailable. Inspect the full discussion.',t.url);
  return {...t,kind,label,action,headline,why,next,rows,amount,quote,blockedBy,firstPrize,poolTotal,offline:issue.offline};
}

async function read(url,fetchFn,signal){
  const response=await fetchFn(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,headers:{Accept:'application/vnd.github+json'}});
  if(!response.ok)throw Error(response.status===403||response.status===429?'GitHub limited anonymous requests. Try later.':'Could not read this public issue. Check its URL.');
  return response.json();
}
export async function checkPublic(input,fetchFn=fetch,signal=AbortSignal.timeout(14000)){
  const t=target(input), issue=await read(t.api,fetchFn,signal);
  if(issue?.pull_request||String(issue?.number)!==t.id||String(issue?.html_url).toLowerCase()!==t.url.toLowerCase()||!['open','closed'].includes(issue.state))throw Error('Only public issues are supported. Check for a transfer or pull request.');
  const expected=Number.isSafeInteger(issue.comments)&&issue.comments>=0?issue.comments:null;
  let comments=[],partial=expected===null;
  if(expected){
    try{
      const count=Math.min(expected,100), page=Math.max(1,Math.ceil(expected/100));
      const incoming=await read(t.api+'/comments?per_page=100&page='+page,fetchFn,signal);
      if(!Array.isArray(incoming)) throw Error('Bad comment list.');
      const owner=issue.user?.id;
      comments=incoming.filter(c=>Number.isSafeInteger(c.id)&&c.id>0&&c.issue_url?.toLowerCase()===t.api.toLowerCase()).map(c=>({
        body:clean(c.body,65536),url:t.url+'#issuecomment-'+c.id,date:clean(c.created_at,10),
        issuer:!!owner&&owner===c.user?.id
      }));
      partial=expected>100||comments.length!==count;
    }catch(e){if(signal?.aborted)throw e;partial=true;}
  }
  return {title:clean(issue.title,170),url:t.url,state:issue.state,body:clean(issue.body,65536),updatedAt:clean(issue.updated_at,32),
    closedAt:clean(issue.closed_at,32),source:'github',partial,comments};
}
