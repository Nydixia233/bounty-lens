import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const issueLimit = 12;
const commentLimit = 100;
const payoutGuide = 'https://support.upwork.com/hc/en-us/articles/211063888-How-to-withdraw-earnings-with-Direct-to-Local-Bank';
const rewardPattern = /\[(\$[1-9]\d*(?:,\d{3})*(?:\.\d{2})?)\]/;
const expensifyBots = new Set(['expensify-chore-bot', 'melvin-bot']);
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
  const body = comment.body.split('\n').filter(line => !/^\s*>/.test(line)).join('\n').trim();
  if (isExpensifyBot(comment)) {
    const selection = body.match(/^📣\s*@([\w-]+)\s+(?:🎉\s*)?(?:you have been assigned to this job!|an offer has been automatically sent to your Upwork account for the Contributor role\b(?!\+))/i);
    if (selection) return { state: 'taken', message: `Expensify 已选实施者 @${selection[1]}` };
    return null;
  }
  const isMaintainer = ['OWNER', 'MEMBER'].includes(comment.authorAssociation);
  const author = comment.author?.login.toLowerCase();
  if (!isMaintainer && (!owner || author !== owner || reviewers.has(author))) return null;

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
  if (issue?.state === 'CLOSED') return { state: 'closed', message: 'GitHub issue 已关闭' };
  if (issue?.state !== 'OPEN' || !comments || !issue.labels?.nodes || !issue.assignees?.nodes) {
    return { state: 'unknown', message: '未能核验 GitHub 状态或评论' };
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
  for (const comment of comments.toReversed()) {
    if (reopenedAt && comment.createdAt < reopenedAt) break;
    const signal = commentSignal(comment, owner, reviewers);
    if (signal) return { ...signal, message: `${signal.message}（${comment.url}）` };
  }
  if (!labels.has('Help Wanted') || /\[Due for payment\b/i.test(issue.title)) {
    return { state: 'closed', message: 'GitHub 当前未开放提案' };
  }

  if (labels.has('Reviewing') || /\[(?:on )?hold\]/i.test(issue.title)) {
    return { state: 'unknown', message: 'GitHub 标注审核中或暂缓，需核验提案是否仍开放' };
  }
  if (issue.comments.totalCount > comments.length) {
    return { state: 'unknown', message: '较早评论超出采样范围，需核验是否已有实施者' };
  }
  if (assignees.some(login => login !== owner && !reviewers.has(login))) {
    return { state: 'unknown', message: '部分 GitHub assignee 的角色待核验' };
  }
  return {
    state: 'open',
    message: assignees.some(login => reviewers.has(login))
      ? 'Help Wanted 仍开放，已指派 Contributor+ 审阅'
      : 'Help Wanted 仍开放',
  };
}

export async function collect(api = githubApi) {
  const { items } = await api([
    'search/issues', '-X', 'GET',
    '-f', 'q=repo:Expensify/App is:issue is:open is:public label:"Help Wanted"',
    '-f', 'sort=created', '-f', 'order=desc', '-F', `per_page=${issueLimit}`,
  ]);
  const paidIssues = items.filter(item => !item.pull_request && Number.isSafeInteger(item.number) && rewardPattern.test(item.title)).slice(0, issueLimit);
  if (!paidIssues.length) return [];

  let liveIssues;
  try {
    const response = await api(['graphql', '-f', `query=${issueQuery(paidIssues.map(({ number }) => number))}`]);
    if (!response.errors?.length) liveIssues = response.data?.repository;
  } catch {
    // Keep the search results as evidence if their details cannot be verified.
  }

  return paidIssues.flatMap(item => {
    const issue = liveIssues?.[`issue${item.number}`];
    const title = issue?.title ?? item.title;
    const amount = title.match(rewardPattern);
    if (!amount) return [];

    const comments = issue?.comments?.nodes?.filter(Boolean);
    const { state, message } = readStatus(issue, comments);
    const proposals = comments ? proposalCount(comments) : -1;
    const countNote = proposals === -1
      ? '提案人数待核验'
      : `最近 ${comments.length} 条评论中识别到至少 ${proposals} 位提案者（估算下限）`;
    const next = {
      open: '按 GitHub 的提案模板说明根因和方案；获选后到 Upwork 接单。',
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
      payout: 'bank',
      evidence: payoutGuide,
      ai: 'allowed',
      fee: 'free',
      state,
      date: beijingDate.format(new Date(item.created_at)),
      deadline: '',
      proposals,
      detail: `${message}。${countNote}。Upwork 接单和收款需完成身份认证。`,
      next,
    }];
  });
}
