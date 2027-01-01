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
    state: 'OPEN', title,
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
  const [reopened] = await collect(fakeApi(issue([announced], {
    timelineItems: { nodes: [{ createdAt: '2026-12-31T12:00:00Z' }] },
  })));
  assert.equal(reopened.state, 'open');
});

test('a failed comment lookup is unknown and a partial sample retains its proposal lower bound', async () => {
  const [unverified] = await collect(fakeApi(new Error('network failure')));
  assert.equal(unverified.state, 'unknown');
  assert.equal(unverified.proposals, -1);
  assert.equal(unverified.url, item.html_url);

  const [partial] = await collect(fakeApi(issue([], {
    comments: { nodes: [comment('Lee', proposal)], totalCount: 200 },
  })));
  assert.equal(partial.state, 'unknown');
  assert.equal(partial.proposals, 1);
});
