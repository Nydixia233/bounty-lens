import assert from "node:assert/strict";
import test from "node:test";
import { collect } from "../sources/taskcity.mjs";

function card(id, { status = "火热竞标中", date = "2026-12-24", bids = "0" } = {}) {
  return `
    <div class="media">
      <div class="media-body">
        <div class="col-sm-8">
          <h4 class="media-heading"><a href="/projects/${id}">A &amp; B &#x5F00;&#21457;</a></h4>
          <p><p>实现 <b>原型</b><br/>交付源码</p></p>
        </div>
        <div class="col-sm-4 border-left">
          <p>
            <span class="label label-default">${status}</span><br/>
            <span>项目发布时间：${date}</span><br/>
            项目预算：￥10,000-15,000<br/>
            项目竞标：<a href="/projects/${id}">${bids}</a><br/>
            城市: 北京市
          </p>
        </div>
      </div>
    </div>`;
}

test("collect reads only the first twelve cards and preserves public listing fields", async (t) => {
  const html = [
    card(101).replace('class="media"', 'class="media expanded"'),
    card(102, { status: "竞标截止", bids: "7" }),
    card(103, { status: "待确认", bids: "—" }),
    ...Array.from({ length: 9 }, (_, i) => card(104 + i)),
    card(113, { date: "" }),
  ].join("");
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(html));
  const results = await collect();

  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(fetchMock.mock.calls[0].arguments[0], "https://www.taskcity.com/projects/");
  assert.deepEqual(results.map((row) => row.id), Array.from({ length: 12 }, (_, i) => `tc-${101 + i}`));
  assert.deepEqual(results[0], {
    id: "tc-101",
    source: "智城",
    title: "A & B 开发",
    url: "https://www.taskcity.com/projects/101",
    reward: "￥10,000-15,000",
    payout: "alipay",
    evidence: "https://taskcity.com/helps",
    ai: "unknown",
    fee: "unknown",
    state: "open",
    date: "2026-12-24",
    deadline: "",
    proposals: 0,
    detail: "实现 原型 交付源码 城市 北京市。 页面状态为火热竞标中。",
    next: "投标前确认发包方近期活跃度、项目款托管、认证与提现费用，以及交付中可使用 AI 的范围。",
  });
  assert.deepEqual(results.slice(1, 3).map(({ state, proposals }) => [state, proposals]), [
    ["closed", 7],
    ["unknown", -1],
  ]);
});

test("collect identifies HTTP errors, missing cards, and malformed project fields", async (t) => {
  const pages = [
    new Response("", { status: 503 }),
    new Response("<h4>登录</h4>"),
    new Response(card(101) + card(102, { date: "" })),
    new Response(card(101) + card(102).replace('class="media"', 'class="changed"')),
  ];
  t.mock.method(globalThis, "fetch", async () => pages.shift());

  await assert.rejects(collect(), /智城项目页请求失败.*HTTP 503/);
  await assert.rejects(collect(), /智城列表结构异常.*找不到项目卡片/);
  await assert.rejects(collect(), /智城列表结构异常.*第 2 个项目/);
  await assert.rejects(collect(), /智城列表结构异常.*第 1 个项目/);
});
