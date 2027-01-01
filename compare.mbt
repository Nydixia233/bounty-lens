///|
/// Return only substantive changes for current listings.
/// A source falling out of a limited page is never evidence of closure.
pub fn changes(
  before : Array[Listing],
  current : Array[Listing],
) -> Map[String, Array[String]] {
  let previous : Map[String, Listing] = Map([])
  let result : Map[String, Array[String]] = Map([])
  for item in before {
    previous[item.id] = item
  }
  for item in current {
    let edits = []
    match previous.get(item.id) {
      None => edits.push("新增")
      Some(old) => {
        if old.state != item.state {
          edits.push("招募状态变更")
        }
        if old.reward != item.reward {
          edits.push("金额变更")
        }
        if old.deadline != item.deadline {
          edits.push("截止时间变更")
        }
        if old.payout != item.payout || old.evidence != item.evidence {
          edits.push("收款信息变更")
        }
        if old.fee != item.fee || old.ai != item.ai {
          edits.push("参与条件变更")
        }
        if old.proposals >= 0 && item.proposals > old.proposals {
          edits.push("竞争增加")
        }
      }
    }
    if !edits.is_empty() {
      result[item.id] = edits
    }
  }
  result
}

///|
/// Accept validated source snapshots. Call separately per source so a failed request
/// cannot create a notification for every item on the next successful refresh.
#export_name("diff")
pub fn diff(previous : String, current : String) -> String {
  @json.to_json(changes(decode(previous), decode(current))).stringify() catch {
    e => @json.to_json({ "error": e.to_string() }).stringify()
  }
}

///|
test "track changes by ID, ignoring rank and page turnover" {
  let a = example()
  let b = { ..a, id: "b", }
  let c = { ..a, id: "c", }
  let edits = changes([b, a], [{ ..a, reward: "¥600", proposals: 4, }, c])
  assert_eq(edits.get("b"), None)
  assert_eq(edits.get(a.id), Some(["金额变更", "竞争增加"]))
  assert_eq(edits.get("c"), Some(["新增"]))
  assert_true(changes([a, b], [b, a]).is_empty())
}
