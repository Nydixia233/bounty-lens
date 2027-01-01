///|
/// Each decision is explainable. Price never compensates for an unavailable payout.
#derive(ToJson)
pub(all) struct Review {
  item : Listing
  bucket : String
  reasons : Array[String]
  age : Int32?
  days_left : Int32?
}

///|
fn domestic(route : String) -> Bool {
  route == "alipay" || route == "wechat" || route == "bank"
}

///|
/// Dates use Beijing calendar days. Check the original time on the final day.
pub fn review(item : Listing, today : Int32) -> Review raise {
  let age = if item.date == "" {
    None
  } else {
    Some(today - day_number(item.date))
  }
  let days_left = if item.deadline == "" {
    None
  } else {
    Some(day_number(item.deadline) - today)
  }
  let stop : Array[String] = []
  let check : Array[String] = []
  let hold : Array[String] = []
  match item.state {
    "closed" => stop.push("已关闭")
    "taken" => stop.push("已选定承接人")
    "open" => ()
    _ => check.push("待核实招募状态")
  }
  match days_left {
    Some(n) if n < 0 => stop.push("已过截止日")
    Some(0) => check.push("今天截止，核对具体时刻")
    _ => ()
  }
  match item.fee {
    "paid" => stop.push("需要先付费")
    "free" => ()
    _ => check.push("先核实接单费用")
  }
  if item.payout == "crypto" {
    stop.push("仅代币结算")
  } else if !domestic(item.payout) || item.evidence.trim().is_empty() {
    check.push("待核实国内收款")
  }
  match item.ai {
    "banned" => stop.push("禁止 AI 辅助")
    "allowed" => ()
    _ => check.push("需确认 AI 规则")
  }
  match age {
    Some(n) if n < 0 => stop.push("尚未开始")
    Some(n) if n > 30 && days_left is None => hold.push("挂牌超过 30 天")
    None if days_left is None => check.push("待确认日期")
    _ => ()
  }
  if item.proposals >= 5 {
    hold.push("已有至少 5 人竞争")
  }
  let bucket = if !stop.is_empty() {
    "skip"
  } else if !hold.is_empty() {
    "later"
  } else if !check.is_empty() {
    "check"
  } else {
    "first"
  }
  let reasons = stop + hold + check
  { item, bucket, reasons, age, days_left, }
}

///|
fn example() -> Listing {
  {
    id: "example",
    source: "demo",
    title: "test",
    url: "https://example.org/1",
    reward: "¥500",
    payout: "bank",
    evidence: "https://example.org/help",
    ai: "allowed",
    fee: "free",
    state: "open",
    date: "2027-01-01",
    deadline: "",
    proposals: 0,
    detail: "",
    next: "",
  }
}

///|
test "require payout evidence, AI and fee status" {
  let t = day_number("2027-01-01")
  let item = example()
  assert_eq(review(item, t).bucket, "first")
  for
    changed in [
      { ..item, ai: "unknown", },
      { ..item, payout: "unknown", },
      { ..item, fee: "unknown", },
      { ..item, evidence: " ", },
    ] {
    assert_eq(review(changed, t).bucket, "check")
  }
  for
    changed in [
      { ..item, fee: "paid", },
      { ..item, state: "taken", },
      { ..item, ai: "banned", },
      { ..item, payout: "crypto", },
    ] {
    assert_eq(review(changed, t).bucket, "skip")
  }
}

///|
test "closed or expired always wins over competition or missing details" {
  let t = day_number("2027-02-01")
  let item = example()
  assert_eq(review(item, t).bucket, "later")
  assert_eq(review({ ..item, deadline: "2027-02-02", }, t).bucket, "first")
  assert_eq(review({ ..item, deadline: "2027-02-01", }, t).bucket, "check")
  assert_eq(
    review({ ..item, deadline: "2027-01-31", proposals: 17, ai: "unknown", }, t).bucket,
    "skip",
  )
}
