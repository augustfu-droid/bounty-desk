// Offline view routing, not an LLM or an eligibility/payment assessment.
// Original, hand-labelled examples train a TF-IDF softmax linear classifier on
// import. No dependencies, network, input execution, or input persistence.
const training = {
  money: [
    'Who supplied the reward funds?',
    'Identify the person who offered the bounty',
    'Show the amount of the promised reward',
    'Whose money funds this issue?',
    'Who promised to pay?',
    'Tell me about the bonus and total prize pool',
    'How much is offered for this task?',
    'Find the offer author and the posted amount',
    'Where did the quoted sum come from?',
    'Who is paying for this bounty?',
    'I want the cash offer evidence',
    'Compare the reward figures',
    '给这笔钱的是谁',
    '看看出资人的承诺金额',
    '谁会付这笔奖金',
    '我想看奖金是多少',
    '悬赏金额和奖池规模',
    '是谁提出了这个价钱',
    '这笔钱由谁提供',
    '显示出钱的人和金额',
    '查看奖金及付款承诺的出处',
    '总奖池里有多少钱',
    '谁给这个项目出资',
    '查看悬赏报价的证据',
  ],
  blockers: [
    'Is it safe to begin work on this issue?',
    'Can I start implementing yet?',
    'Show anything that prevents me from starting',
    'What restrictions apply?',
    'Was the offer withdrawn later?',
    'Did the requirements change?',
    'Am I eligible for the reward?',
    'Show the latest conditions and blockers',
    'Could a later reply invalidate the original offer?',
    'Check whether work may begin',
    'I need to know about cancellations or limitations',
    'Any obstacles before I start?',
    'What might stop work from starting?',
    'Explain the eligibility rules for participation',
    'Review the withdrawal notice and its effect on starting work',
    'Check if this bounty is withdrawn',
    'Was funding cancelled?',
    '现在可以开始做了吗',
    '开工前有没有限制',
    '我能不能直接开始开发',
    '这项悬赏后来撤回了吗',
    '有什么会阻止我开工',
    '检查后来的变化和新条件',
    '参与资格有哪些要求',
    '能否马上开工',
    '这笔奖金有什么领取限制',
    '有没有被取消或者撤销',
    '看看最新回复是否改变了条件',
    '核查开始工作前的障碍',
  ],
  ask: [
    'Help me draft a question for the maintainer',
    'What should my next step be?',
    'What do I need to ask before proceeding?',
    'Suggest a message to the project owner',
    'How should I contact the maintainer?',
    'Give me follow-up questions',
    'What clarification should I request?',
    'Help me phrase my reply',
    'What should I ask them to confirm?',
    'Show the next action to take',
    'How do I ask the owner about payment?',
    'Draft a question about eligibility for the maintainer',
    '帮我向维护者提问',
    '下一步应该做什么',
    '我该怎么联系对方确认',
    '帮我写一段询问的话',
    '怎么向对方问清楚',
    '应该问项目负责人哪些问题',
    '给我一条追问建议',
    '帮忙起草给维护者的消息',
    '接下来要采取什么行动',
    '如何问对方奖金的事',
    '怎么询问维护者我的参与资格',
    '请建议我回复对方的措辞',
  ],
  all: [
    'Show the complete review',
    'I am unsure which view I need',
    'Tell me about this bounty',
    'Show everything available',
    'I need both the funds and the restrictions',
    'Who is paying and what should I ask next?',
    'Show the reward and whether work can begin',
    'Both reward details and work limitations',
    'Hello there',
    'Write a recipe for dinner',
    'What is the weather forecast?',
    'Explain quantum physics',
    'What is the current stock price?',
    '全面看看这个任务',
    '我不确定要看什么',
    '显示所有证据',
    '奖金和开工条件都要看',
    '谁出钱以及下一步问什么',
    '你好呀',
    '今天外面会下雨吗',
    '给我做一道数学题',
    '帮我翻译这篇文章',
    '显示金额与限制以及提问建议',
    '奖金来源与资格限制都需要了解',
    '同时查看出资人以及开工障碍',
  ],
};

// Generic grammatical words should not turn an unrelated question into a
// reward request merely because it asks "how much" or "是多少".
const stopwords = new Set(('a an the this that these those of to me i my for it please with about actually ' +
  'is are am was were be been being has have had do does did will would can could may might ' +
  'at on in from by as than then there any some how much what which whose who').split(' '));
const stopChars = new Set('我你的了是吗呢呀啊在有这个一下请把将想看要');

function features(text) {
  const result = new Map();
  const add = (key, weight) => result.set(key, (result.get(key) || 0) + weight);
  const normalized = text.normalize('NFKC').toLowerCase();
  const words = (normalized.match(/[a-z]+/g) || [])
    .filter(word => !stopwords.has(word))
    .map(word => word.length > 4 ? word.replace(/ing$|ed$|s$/g, '') : word);
  for (let i = 0; i < words.length; i++) {
    add(`w:${words[i]}`, 1);
    if (i) add(`p:${words[i - 1]} ${words[i]}`, 0.5);
  }
  for (const run of normalized.match(/[\p{Script=Han}]+/gu) || []) {
    const chars = [...run];
    for (let i = 0; i < chars.length; i++) {
      if (!stopChars.has(chars[i])) add(`c:${chars[i]}`, 0.3);
      if (i && !stopChars.has(chars[i - 1]) && !stopChars.has(chars[i]) &&
        chars[i - 1] + chars[i] !== '多少') add(`h:${chars[i - 1]}${chars[i]}`, 1);
    }
  }
  return result;
}

function train(examples) {
  const documents = Object.entries(examples).flatMap(([label, texts]) =>
    texts.map(text => ({label, vector: features(text)})));
  const frequencies = new Map();
  for (const {vector} of documents) {
    for (const key of vector.keys()) frequencies.set(key, (frequencies.get(key) || 0) + 1);
  }
  const idf = new Map([...frequencies].map(([key, count]) =>
    [key, 1 + Math.log((documents.length + 1) / (count + 1))]));
  const unknownIdf = 1 + Math.log(documents.length + 1);
  const vectorize = vector => {
    let norm = 0;
    for (const [key, count] of vector) {
      const weight = Math.sqrt(count) * (idf.get(key) ?? unknownIdf);
      vector.set(key, weight);
      norm += weight * weight;
    }
    if (norm) for (const [key, weight] of vector) vector.set(key, weight / Math.sqrt(norm));
    return vector;
  };
  for (const document of documents) vectorize(document.vector);
  const labels = Object.keys(examples);
  const weights = labels.map(() => new Map());
  const predict = vector => {
    const logits = weights.map(weight => {
      let score = 0;
      for (const [key, value] of vector) score += (weight.get(key) || 0) * value;
      return score;
    });
    const maximum = Math.max(...logits);
    const exps = logits.map(score => Math.exp(score - maximum));
    const total = exps.reduce((sum, value) => sum + value, 0);
    return exps.map(value => value / total);
  };
  // Deterministic batch gradient descent on cross-entropy, with L2 decay.
  // These fitted scores are not calibrated probabilities of user intent.
  for (let epoch = 0; epoch < 180; epoch++) {
    const gradients = labels.map(() => new Map());
    for (const {label, vector} of documents) {
      const probabilities = predict(vector);
      labels.forEach((candidate, index) => {
        const error = Number(candidate === label) - probabilities[index];
        for (const [key, value] of vector) {
          gradients[index].set(key, (gradients[index].get(key) || 0) + error * value);
        }
      });
    }
    weights.forEach((weight, index) => {
      for (const [key, gradient] of gradients[index]) {
        weight.set(key, (weight.get(key) || 0) * 0.995 + gradient * 0.8);
      }
    });
  }
  return {labels, predict, vectorize};
}

const model = train(training);

/** Select an evidence view only. Unknown, vague, or competing intents use all. */
export function classifyIntent(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 1000) return 'all';
  const query = model.vectorize(features(text));
  const ranked = model.predict(query).map((score, index) =>
    [model.labels[index], score]).sort((a, b) => b[1] - a[1]);
  const [[label, best], [, runnerUp]] = ranked;
  return best >= 0.55 && best - runnerUp >= 0.15 ? label : 'all';
}
