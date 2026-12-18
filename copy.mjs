export const cn={
  withdrawn:['已撤回','跳过','发帖人已撤回悬赏。','原价仍能搜到，后续撤回记录优先。','不用为这条需求开工。'],
  closed:['已关闭','跳过','任务已关闭。','已关闭的问题仍可能显示旧赏金，无法据此判断是否付过款。','再次投入前先查原帖。'],
  pool:['多人奖池','竞赛','奖金由多位获奖者分享。','评委决定获奖人。贡献符合要求也可能没有奖金。','先核参赛资格、评审日和付款日。'],
  terms:['有条件','暂缓','先核对参与条件。','存在前置任务或资格要求。','开工前请核对参与条款和前置任务。'],
  suggestion:['他人提议','询问','金额来自另一位申请人。','原帖未指定报酬，评论中的报价没有获得确认。','Could you confirm the funded scope, acceptance criteria and payment method in writing?'],
  verify:['待核实','查证','先确认金额是否有效。','显示开放且出现价格，仍不能推断已获得有偿委托。','Is this bounty funded and unclaimed, and which acceptance test triggers payment?'],
  none:['未见报价','查证','暂未查到明确的美元金额。','当前核对的文本中没有明确的美元报价。','Is there an approved, funded scope for this issue?']
};
export const cnTitles={
  61:'追踪贯穿 Temporal 工作进程的请求',1391:'在单独窗口编辑邮件草稿',
  294:'开发可复用的知识包或工具',6832:'为申请列表添加分页'
};
export const cnEvidence={
  Listing:['原帖',r=>r.quote?'描述提及 '+r.price+(r.poolTotal?' 的总奖池。':'。'):'原帖未注明美元金额。'],
  'Author update':['发帖人补充',()=> '发帖人已撤回悬赏。'],
  Withdrawal:['撤回措辞',()=> '原帖有撤回相关措辞，请结合上下文复核。'],
  Status:['任务状态',()=> 'GitHub 显示这条任务已关闭。'],
  Contributor:['其他参与者',r=> '其他参与者询问能否按 '+r.price+' 立项，尚未确认其有权付款。'],
  'Award rules':['奖金规则',()=> '最多五位获奖者，第一名 $400，每人最多一项。'],
  'First prize':['单项奖金',r=>'原帖列出一等奖为 '+r.firstPrizeText+'。请核对完整评审规则。'],
  Timing:['评审安排',()=> '12 月 28 日截止，之后评审。未承诺付款日。'],
  Dependency:['前置任务',()=> '记录采集时，前置任务 #8011 仍开放。'],
  Blocker:['前置任务',r=>'原帖指明需先完成 #'+r.blockedBy+'。请打开链接核实当前状态。'],
  Eligibility:['资格要求',()=> '第 1.1 节要求美国公民资格。本工具不推断任何人的资格。'],
  'Missing context':['信息有限',()=> '评论不全或未读取，请打开完整讨论。']
};
