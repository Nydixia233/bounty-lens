import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const issueLimit = 12;
const commentLimit = 100;
const payoutGuide = 'https://support.upwork.com/hc/en-us/articles/211063888-How-to-withdraw-earnings-with-Direct-to-Local-Bank';
const rewardPattern = /\[(\$[1-9]\d*(?:,\d{3})*(?:\.\d{2})?)\]/;
const expensifyBots = new Set(['expensify-chore-bot', 'melvin-bot']);
const feeType = '(?:(?:up[ -]?front )?(?:entry|registration|application|participation|submission) fee|up[ -]?front fee)';
const upfrontFeePattern = new RegExp([
  `(?:^|[.!?:,;]\\s+|\\b(?:an?|the) )${feeType} (?:is |will be )?(?:required|mandatory|due)\\b`,
  `\\b(?:must pay|need to pay|requires?) [^.!?]{0,30}\\b${feeType}\\b`,
  '\\b(?:must|need to) pay [^.!?]{0,50}\\b(?:up[ -]?front|before (?:applying|submitting|participating))\\b',
].join('|'), 'i');
const beijingDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
});

async function githubApi(args) {
  try {
    const { stdout } = await runFile('gh', ['api', '--hostname', 'github.com', ...args], {
      timeout: 25_000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
    return JSON.parse(stdout);
  } catch {
    throw new Error('GitHub CLI 未能读取 Expensify 数据');
  }
}

function issueQuery(numbers) {
  const issues = numbers.map(number => `issue${number}: issue(number: ${number}) {
    state title body
    assignees(first: 50) { nodes { login } }
    labels(first: 50) { nodes { name } }
    timelineItems(last: 1, itemTypes: [REOPENED_EVENT]) { nodes { ... on ReopenedEvent { createdAt } } }
    comments(last: ${commentLimit}) {
      totalCount
      nodes { author { login __typename } authorAssociation body createdAt url }
    }
  }`);
  return `query { repository(owner: "Expensify", name: "App") { ${issues.join('\n')} } }`;
}

function isExpensifyBot(comment) {
  return comment.author?.__typename === 'Bot' && expensifyBots.has(comment.author.login.toLowerCase());
}

function unquotedText(body = '') {
  return body.replace(/<!--[\s\S]*?-->|^\s*>.*$/gm, '').trim();
}

function listingTerms(body, url) {
  const text = unquotedText(body).replace(/[*_`]/g, '').replace(/\s+/g, ' ');
  const bansAI = /(?:\bno (?:use of )?(?:generative )?AI\b|\bAI(?:[- ](?:generated|assisted))?(?: (?:tools?|submissions?|assistance|content|code|use))? (?:is |are )?(?:prohibited|forbidden|banned|not (?:allowed|permitted))\b|\b(?:do not|don['’]t|must not|cannot) use (?:generative )?AI\b)/i.test(text);
  const tokensOnly = /(?:\b(?:payment|payout|reward|bounty|paid)\b[^.!?]{0,45}\b(?:only|exclusively)\s+(?:in\s+)?(?:tokens?|crypto(?:currency)?|USDC|USDT|ETH|BTC)\b|\b(?:payment|payout|reward|bounty|paid)\b[^.!?]{0,45}\b(?:tokens?|crypto(?:currency)?|USDC|USDT|ETH|BTC)(?:[ -]only\b|\s+exclusively\b)|\b(?:tokens?|crypto(?:currency)?|USDC|USDT|ETH|BTC)[ -]only (?:payment|payout|reward|bounty)\b)/i.test(text);
  const upfrontFee = upfrontFeePattern.test(text);
  const notes = [];
  if (bansAI) notes.push('该任务正文禁止使用 AI');
  if (tokensOnly) notes.push('该任务正文规定仅以代币支付');
  if (upfrontFee) notes.push('该任务正文要求先付费');
  if (!tokensOnly) notes.push('Upwork 接单和收款需完成身份认证');
  return {
    payout: tokensOnly ? 'crypto' : 'bank',
    evidence: tokensOnly ? url : payoutGuide,
    ai: bansAI ? 'banned' : 'allowed',
    fee: upfrontFee ? 'paid' : 'free',
    note: `${notes.join('。')}。`,
  };
}

function proposalCount(comments) {
  const authors = new Set();
  for (const { author, body } of comments) {
    if (author?.__typename !== 'User') continue;
    const sections = body.replace(/<!--[\s\S]*?-->/g, '').split(/^#{1,5}[ \t]+/m).slice(1);
    if (!sections.some(section => /^proposal\b/i.test(section))) continue;
    const answers = sections.filter(section => {
      const newline = section.indexOf('\n');
      return newline !== -1 && section.slice(newline + 1).trim();
    });
    if (!answers.some(section => /^(?:what is the )?root cause\b/i.test(section))) continue;
    if (!answers.some(section => /^(?:what changes do you|proposed (?:solution|change))\b/i.test(section))) continue;
    authors.add(author.login.toLowerCase());
  }
  return authors.size;
}

function commentSignal(comment, owner, reviewers) {
  // Ignore Markdown blockquotes when looking for a first-hand decision.
  const body = unquotedText(comment.body);
  if (isExpensifyBot(comment)) {
    const selection = body.match(/^📣\s*@([\w-]+)\s+(?:🎉\s*)?(?:you have been assigned to this job!|an offer has been automatically sent to your Upwork account for the Contributor role\b(?!\+))/i);
    if (selection) return { state: 'taken', message: `Expensify 已选实施者 @${selection[1]}` };
    return null;
  }
  const isMaintainer = ['OWNER', 'MEMBER'].includes(comment.authorAssociation);
  const author = comment.author?.login.toLowerCase();
  if (!isMaintainer && (!owner || author !== owner || reviewers.has(author))) return null;

  if (/(?:^|[.!]\s+)(?:we(?: are|['’]re) (?:now )?accepting (?:new )?proposals again|reopening (?:this|the) (?:issue|ticket) for (?:new )?proposals)\b/i.test(body)) {
    return { state: 'reopened', message: '维护者已宣布重新接收提案' };
  }
  const selection = body.match(/^(?:(?:I|we)(?: have|['’]ve)?\s+)?(?:accepted|approved|selected) (?:the )?proposal (?:from|by) @([\w-]+)\b/i);
  if (selection && !/\b(?:reviewer|Contributor\+)\s+(?:role|position)\b/i.test(body.split('\n')[0])) {
    return { state: 'taken', message: `维护者已选实施提案 @${selection[1]}` };
  }
  if (/^(?:closing (?:this|the) (?:issue|ticket)\b(?:[.!]| (?:as|because)\b)|we(?: are|['’]re) no longer accepting proposals\b)/i.test(body)) {
    return { state: 'closed', message: '维护者已宣布关闭提案' };
  }
  return null;
}

function readStatus(issue, comments) {
  if (!issue) {
    return { state: 'unknown', message: '未能核验 GitHub 状态或评论', roundComments: null };
  }

  const labels = new Set(issue.labels.nodes.map(({ name }) => name));
  const assignees = issue.assignees.nodes.map(({ login }) => login.toLowerCase());
  const issueOwner = issue.body?.match(/<summary>Issue Owner<\/summary>\s*Current Issue Owner:\s*@([\w-]+)\s*<\/details>/i)?.[1].toLowerCase();
  const owner = assignees.includes(issueOwner) ? issueOwner : null;
  const reviewers = new Set();
  for (const comment of comments.filter(isExpensifyBot)) {
    const reviewer = comment.body.match(/^Triggered auto assignment to Contributor-plus team member for initial proposal review\s*-\s*@([\w-]+)\b/i);
    if (reviewer) reviewers.add(reviewer[1].toLowerCase());
  }
  const reopenedAt = issue.timelineItems?.nodes?.[0]?.createdAt;
  const currentComments = reopenedAt ? comments.filter(comment => comment.createdAt >= reopenedAt) : comments;
  let latestDecision;
  let restartIndex = -1;
  for (let index = currentComments.length - 1; index >= 0; index--) {
    const comment = currentComments[index];
    const signal = commentSignal(comment, owner, reviewers);
    if (!signal) continue;
    latestDecision ??= { ...signal, message: `${signal.message}（${comment.url}）` };
    if (signal.state === 'reopened') {
      restartIndex = index;
      break;
    }
  }
  const roundComments = currentComments.slice(restartIndex + 1);
  if (issue.state === 'CLOSED') return { state: 'closed', message: 'GitHub issue 已关闭', roundComments };
  if (latestDecision && latestDecision.state !== 'reopened') return { ...latestDecision, roundComments };
  if (!labels.has('Help Wanted') || /\[Due for payment\b/i.test(issue.title)) {
    return { state: 'closed', message: 'GitHub 当前未开放提案', roundComments };
  }

  if (latestDecision?.state === 'reopened') return { ...latestDecision, state: 'open', roundComments };
  if (labels.has('Reviewing') || /\[(?:on )?hold\]/i.test(issue.title)) {
    return { state: 'unknown', message: 'GitHub 标注审核中或暂缓，需核验提案是否仍开放', roundComments };
  }
  if (issue.comments.totalCount > comments.length && (!reopenedAt || comments[0]?.createdAt >= reopenedAt)) {
    return { state: 'unknown', message: '较早评论超出采样范围，需核验是否已有实施者', roundComments };
  }
  if (assignees.some(login => login !== owner && !reviewers.has(login))) {
    return { state: 'unknown', message: '部分 GitHub assignee 的角色待核验', roundComments };
  }
  return {
    state: 'open',
    message: assignees.some(login => reviewers.has(login))
      ? 'Help Wanted 仍开放，已指派 Contributor+ 审阅'
      : 'Help Wanted 仍开放',
    roundComments,
  };
}

export async function collect(api = githubApi) {
  const { items, incomplete_results } = await api([
    'search/issues', '-X', 'GET',
    '-f', 'q=repo:Expensify/App is:issue is:open is:public label:"Help Wanted"',
    '-f', 'sort=created', '-f', 'order=desc', '-F', `per_page=${issueLimit}`,
  ]);
  if (incomplete_results) throw new Error('Expensify GitHub 搜索返回不完整结果');
  const paidIssues = items.filter(item => !item.pull_request && Number.isSafeInteger(item.number) && rewardPattern.test(item.title)).slice(0, issueLimit);
  if (!paidIssues.length) return [];

  let liveIssues;
  let partial = false;
  try {
    const response = await api(['graphql', '-f', `query=${issueQuery(paidIssues.map(({ number }) => number))}`]);
    liveIssues = response.data?.repository;
    partial = !!response.errors?.length;
  } catch {
    // Keep the search results as evidence if their details cannot be verified.
    partial = true;
  }

  const rows = paidIssues.flatMap(item => {
    const issue = liveIssues?.[`issue${item.number}`];
    const complete = ['OPEN', 'CLOSED'].includes(issue?.state) && typeof issue.body === 'string'
      && Array.isArray(issue.labels?.nodes) && Array.isArray(issue.assignees?.nodes)
      && Array.isArray(issue.comments?.nodes) && Number.isInteger(issue.comments.totalCount);
    if (!complete) partial = true;
    const title = issue?.title ?? item.title;
    const amount = title.match(rewardPattern);
    if (!amount) return [];

    const comments = complete ? issue.comments.nodes.filter(Boolean) : null;
    const { state, message, roundComments } = readStatus(complete ? issue : null, comments);
    const proposals = roundComments ? proposalCount(roundComments) : -1;
    const countNote = proposals === -1
      ? '提案人数待核验'
      : `本轮 ${roundComments.length} 条可见评论中识别到至少 ${proposals} 位提案者（估算下限）`;
    const { note, ...terms } = listingTerms(issue?.body ?? item.body, item.html_url);
    const next = {
      open: terms.payout === 'crypto'
        ? '在 GitHub 核对任务正文中的代币与支付条款。'
        : '按 GitHub 的提案模板说明根因和方案。获选后到 Upwork 接单。',
      unknown: '在 GitHub 核实是否仍收提案和已指派角色，再决定是否提交。',
      taken: '查看认领评论；如项目重新招募，再提交提案。',
      closed: '查看 GitHub 的关闭或标签记录。',
    }[state];

    return [{
      id: `exp-${item.number}`,
      source: 'Expensify',
      title: amount.index === 0 ? title.slice(amount[0].length).trimStart() : title,
      url: item.html_url,
      reward: amount[1],
      ...terms,
      state,
      date: beijingDate.format(new Date(item.created_at)),
      deadline: '',
      proposals,
      detail: `${message}。${countNote}。${note}`,
      next,
    }];
  });
  if (partial) rows.partial = true;
  return rows;
}
