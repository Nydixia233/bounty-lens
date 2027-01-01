///|
/// Escape external text and attributes even when the page is saved locally.
fn html(value : String) -> String {
  value
  .replace_all(old="&", new="&amp;")
  .replace_all(old="<", new="&lt;")
  .replace_all(old=">", new="&gt;")
  .replace_all(old="\"", new="&quot;")
  .replace_all(old="'", new="&#39;")
}

///|
fn field(name : String, value : String) -> String {
  "<dt>" + html(name) + "</dt><dd>" + html(value) + "</dd>"
}

///|
fn label(key : String) -> String {
  match key {
    "first" => "优先查看"
    "check" => "待核实"
    "later" => "暂缓"
    "skip" => "排除"
    "bank" => "国内银行卡"
    "alipay" => "支付宝"
    "wechat" => "微信"
    "crypto" => "代币"
    "allowed" => "允许辅助"
    "banned" => "禁止使用"
    "free" => "无前置报名费"
    "paid" => "需前置付费"
    _ => "待核实"
  }
}

///|
fn external(url : String, text : String, main~ : Bool = false) -> String {
  if !url.has_prefix("https://") {
    return ""
  }
  let cls = if main { "primary" } else { "reference" }
  "<a class=\"" +
  cls +
  "\" href=\"" +
  html(url) +
  "\" target=\"_blank\" rel=\"noreferrer\">" +
  html(text) +
  "</a>"
}

///|
fn references(r : Listing) -> String {
  let evidence = if r.source == "MoonBit" {
    "报名与收款字段"
  } else {
    "收款依据"
  }
  let more = match r.source {
    "智城" => external("https://www.taskcity.com/enterprises", "认证费用")
    "Expensify" =>
      external(
        "https://github.com/Expensify/App/blob/main/contributingGuides/AI_ETIQUETTE.md",
        "AI 规则",
      )
    "MoonBit" =>
      external(
        "https://bxup9uklfcb.feishu.cn/wiki/Dx4Bwd6D1i3GfHkajQCcF7SznEd", "赛事章程",
      )
    _ => ""
  }
  external(r.url, "查看原任务 ↗", main=true) +
  external(r.evidence, evidence) +
  more
}

///|
/// A readable review with source links for both interactive and script-free clients.
pub fn render_detail(row : Review, edits : Array[String]) -> String {
  let r = row.item
  let out = StringBuilder()
  let badge = html(label(row.bucket))
  out.write_string(
    (
      $|<div class="meta"><span>\{html(r.source)} / \{html(r.id)}</span>
      $|<span class="badge \{html(row.bucket)}">\{badge}</span></div>
      $|<h2>\{html(r.title)}</h2><div class="price">\{html(r.reward)}</div><dl>
    ),
  )
  out.write_string(field("收款方式", label(r.payout)))
  out.write_string(field("AI 使用", label(r.ai)))
  out.write_string(field("参与费用", label(r.fee)))
  if r.date != "" {
    let date_label = if r.source == "MoonBit" {
      "赛季起始月"
    } else {
      "发布日期"
    }
    let date = if r.source == "MoonBit" {
      r.date[:7].to_owned()
    } else {
      r.date
    }
    out.write_string(field(date_label, date))
  }
  if r.deadline != "" {
    out.write_string(field("截止日期", r.deadline + "（北京）"))
  }
  if r.proposals >= 0 {
    let text = match r.source {
      "Expensify" => "至少 " + r.proposals.to_string() + " 位提案者"
      "智城" => r.proposals.to_string() + " 家竞标"
      _ => r.proposals.to_string() + " 人参与"
    }
    out.write_string(field("竞争情况", text))
  }
  if !row.reasons.is_empty() {
    out.write_string(field("筛选依据", row.reasons.join(" · ")))
  }
  if !edits.is_empty() {
    out.write_string(field("较上次", edits.join(" · ")))
  }
  out.write_string(
    (
      $|</dl><p>\{html(r.detail)}</p>
      $|<div class="action"><b>下一步</b>\{html(r.next)}</div>
      $|<div class="links">\{references(r)}</div>
    ),
  )
  out.to_string()
}

///|
/// Generate all detail cards ahead of time for offline and print access.
#export_name("cards")
pub fn cards(raw : String, date : String, updates : String) -> String {
  try {
    let edits : Map[String, Array[String]] = @json.from_json(
      @json.parse(updates),
    )
    let out = StringBuilder()
    for i, row in rank(decode(raw), date) {
      let body = render_detail(row, edits.get_or_default(row.item.id, []))
      out.write_string(
        (
          $|<article id="card-\{i}">\{body}</article>
        ),
      )
    }
    out.to_string()
  } catch {
    e => fail_card(e.to_string())
  }
}

///|
fn fail_card(message : String) -> String {
  "<div class=\"warn\">" + html(message) + "</div>"
}

///|
test "escape untrusted listing text and link attributes" {
  let record = {
    ..example(),
    title: "A </script><img>",
    detail: "<b>custom</b>",
    url: "https://example.org/\" onclick=\"alert(0)",
  }
  let result = render_detail(review(record, day_number("2027-01-01")), ["<tag>"])
  assert_false(result.contains("<img>"))
  assert_false(result.contains("\" onclick="))
  assert_true(result.contains("&lt;/script&gt;"))
  assert_true(result.contains("&lt;tag&gt;"))
  assert_true(result.contains("国内银行卡"))
  assert_eq(external("javascript:alert(0)", "bad"), "")
}
