import assert from 'node:assert/strict';
import test from 'node:test';
import { collect } from '../sources/github.mjs';

const repoUrl = 'https://github.com/Expensify/App/issues';
const title = '[$250] Correct receipt preview';
const item = { number: 99, title, html_url: `${repoUrl}/99`, created_at: '2026-12-29T18:00:00Z' };
const proposal = '## Proposal\n\n### What is the root cause of that problem?\nThe preview caches the receipt.\n\n### What changes do you think we should make in order to solve the problem?\nUpdate the cache when the receipt changes.';

function comment(login, body, authorAssociation = 'CONTRIBUTOR', __typename = 'User') {
  return {
    author: { login, __typename },
    authorAssociation,
    body,
    url: `${item.html_url}#issuecomment-5`,
    createdAt: '2026-12-30T12:00:00Z',
  };
}

function issue(nodes, fields = {}) {
  return {
    state: 'OPEN', title, body: '',
    labels: { nodes: [{ name: 'Help Wanted' }] },
    assignees: { nodes: [] },
    comments: { nodes, totalCount: nodes.length },
    ...fields,
  };
}

function fakeApi(results, items = [item]) {
  return async args => {
    if (args[0] === 'search/issues') {
      assert.match(args.join(' '), /is:issue is:open is:public label:"Help Wanted"/);
      assert.ok(args.includes('per_page=12'));
      return { items };
    }
    assert.equal(args[0], 'graphql');
    assert.match(args[2], /comments\(last: 100\)/);
    if (results instanceof Error) throw results;
    return { data: { repository: { issue99: results } } };
  };
}

test('reviewer assignment leaves the issue open and each human proposal author counts once', async () => {
  const reviewer = comment('expensify-chore-bot', 'Triggered auto assignment to Contributor-plus team member for initial proposal review - @reviewer (`External`)', 'NONE', 'Bot');
  const live = issue([
    reviewer,
    comment('reviewer', 'I approved the proposal from @Lee.'),
    comment('Lee', proposal),
    comment('lee', proposal),
    comment('people-bot', proposal, 'NONE', 'Bot'),
    comment('interested', 'I can do this'),
    comment('external', 'I accepted the proposal from @someone.'),
    comment('other', '## Proposal\n### What is the root cause?\n### What changes do you think we should make?\n<!-- placeholder -->'),
  ], {
    assignees: { nodes: [{ login: 'reviewer' }] },
    body: '<details><summary>Issue Owner</summary>Current Issue Owner: @reviewer</details>',
  });
  const [listing] = await collect(fakeApi(live, [item, { ...item, number: 100, title: 'Unpaid example' }]));
  assert.equal(listing.id, 'exp-99');
  assert.equal(listing.title, 'Correct receipt preview');
  assert.equal(listing.date, '2026-12-30');
  assert.equal(listing.reward, '$250');
  assert.equal(listing.payout, 'bank');
  assert.match(listing.evidence, /support\.upwork\.com\/.*211063888/);
  assert.equal(listing.state, 'open');
  assert.equal(listing.proposals, 1);
  assert.match(listing.detail, /Contributor\+ 审阅.*估算下限.*身份认证/);
});

test('explicit implementation offer and later maintainer closure keep comment evidence', async () => {
  const offered = comment('melvin-bot', '📣 @chosen 🎉 An offer has been automatically sent to your Upwork account for the Contributor role 🎉', 'CONTRIBUTOR', 'Bot');
  const [taken] = await collect(fakeApi(issue([offered])));
  assert.equal(taken.state, 'taken');
  assert.match(taken.detail, /@chosen.*#issuecomment-5/);
  const [closed] = await collect(fakeApi(issue([
    offered,
    comment('maintainer', 'Closing this issue because the feature was removed.', 'MEMBER'),
  ])));
  assert.equal(closed.state, 'closed');
  assert.match(closed.detail, /关闭提案.*#issuecomment-5/);
});

test('closed or reopened GitHub state takes precedence over historical comments', async () => {
  const announced = comment('melvin-bot', '📣 @chosen You have been assigned to this job!', 'CONTRIBUTOR', 'Bot');
  const [closed] = await collect(fakeApi(issue([announced], { state: 'CLOSED' })));
  assert.equal(closed.state, 'closed');
  const [reopened] = await collect(fakeApi(issue([
    announced,
    comment('old', proposal),
    { ...comment('fresh', proposal), createdAt: '2026-12-31T13:00:00Z' },
  ], {
    timelineItems: { nodes: [{ createdAt: '2026-12-31T12:00:00Z' }] },
  })));
  assert.equal(reopened.state, 'open');
  assert.equal(reopened.proposals, 1);
});

test('a failed comment lookup is unknown and a partial sample retains its proposal lower bound', async () => {
  const failed = await collect(fakeApi(new Error('network failure')));
  assert.equal(failed.partial, true);
  const [unverified] = failed;
  assert.equal(unverified.state, 'unknown');
  assert.equal(unverified.proposals, -1);
  assert.equal(unverified.url, item.html_url);

  const sampled = await collect(fakeApi(issue([], {
    comments: { nodes: [comment('Lee', proposal)], totalCount: 200 },
  })));
  assert.notEqual(sampled.partial, true);
  const [partial] = sampled;
  assert.equal(partial.state, 'unknown');
  assert.equal(partial.proposals, 1);
});

test('incomplete REST searches fail instead of returning a snapshot', async () => {
  await assert.rejects(collect(async () => ({ items: [item], incomplete_results: true })), /不完整结果/);
});

test('missing GraphQL issues leave useful live rows intact and mark the batch partial', async () => {
  const rows = await collect(fakeApi(issue([]), [{ ...item, number: 100 }, item]));
  assert.equal(rows.partial, true);
  assert.deepEqual(rows.map(listing => [listing.id, listing.state, listing.proposals]), [
    ['exp-100', 'unknown', -1], ['exp-99', 'open', 0],
  ]);
});

test('issue-specific AI ban, token payout and upfront fee override platform terms', async () => {
  const body = '**No AI tools allowed.** Payment is in tokens only. An upfront application fee is required.';
  const [restricted] = await collect(fakeApi(issue([], { body })));
  assert.deepEqual([restricted.ai, restricted.payout, restricted.fee], ['banned', 'crypto', 'paid']);
  assert.equal(restricted.evidence, item.html_url);
  assert.match(restricted.detail, /禁止使用 AI.*仅以代币支付.*要求先付费/);

  const quoted = `> ${body}\n<!-- ${body} -->\nNo upfront fee is required.`;
  const [standard] = await collect(fakeApi(issue([], { body: quoted })));
  assert.deepEqual([standard.ai, standard.payout, standard.fee], ['allowed', 'bank', 'free']);
});

test('maintainer can restart proposals without a GitHub reopen event', async () => {
  const offered = comment('melvin-bot', '📣 @chosen You have been assigned to this job!', 'CONTRIBUTOR', 'Bot');
  const notice = 'The previous assignee withdrew. We are accepting proposals again.';
  const history = [offered, comment('old', proposal), comment('chosen', notice), comment('previous', proposal)];
  const assignments = { assignees: { nodes: [{ login: 'chosen' }] } };
  const [taken] = await collect(fakeApi(issue(history, assignments)));
  assert.equal(taken.state, 'taken');
  assert.equal(taken.proposals, 2);

  history.push(comment('maintainer', notice, 'MEMBER'), comment('fresh', proposal));
  const [reopened] = await collect(fakeApi(issue(history, {
    ...assignments, labels: { nodes: [{ name: 'Help Wanted' }, { name: 'Reviewing' }] },
  })));
  assert.equal(reopened.state, 'open');
  assert.equal(reopened.proposals, 1);
  assert.match(reopened.detail, /重新接收提案.*#issuecomment-5/);

  history.push(comment('maintainer', 'We selected the proposal from @fresh.', 'MEMBER'));
  const [retaken] = await collect(fakeApi(issue(history, assignments)));
  assert.equal(retaken.state, 'taken');
  assert.equal(retaken.proposals, 1);
});
