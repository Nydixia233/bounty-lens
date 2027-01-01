///|
/// Allow only one canonical record per source ID. Break ranking ties deterministically.
fn priority(bucket : String) -> Int32 {
  match bucket {
    "first" => 0
    "check" => 1
    "later" => 2
    _ => 3
  }
}

///|
fn compare_reviews(a : Review, b : Review) -> Int32 {
  let diff = priority(a.bucket) - priority(b.bucket)
  if diff != 0 {
    return diff
  }
  let deadline = a.days_left
    .unwrap_or(4000000)
    .compare(b.days_left.unwrap_or(4000000))
  if deadline != 0 {
    return deadline
  }
  let date = b.item.date.compare(a.item.date)
  if date != 0 {
    return date
  }
  a.item.id.compare(b.item.id)
}

///|
pub fn rank(items : Array[Listing], date : String) -> Array[Review] raise {
  let today = day_number(date)
  let seen : Map[String, Bool] = Map([])
  let rows = []
  for entry in items {
    if entry.id.trim().is_empty() || entry.title.trim().is_empty() {
      fail("任务缺少 ID 或标题")
    }
    if seen.contains(entry.id) {
      fail("重复任务：" + entry.id)
    }
    seen[entry.id] = true
    if !entry.url.has_prefix("https://") ||
      (entry.evidence != "" && !entry.evidence.has_prefix("https://")) {
      fail("链接必须使用 HTTPS：" + entry.id)
    }
    rows.push(review(entry, today))
  }
  rows.sort_by(compare_reviews)
  rows
}

///|
/// Stable JSON boundary for the JS collector. Return a diagnostic on malformed sources.
#export_name("evaluate")
pub fn evaluate(raw : String, date : String) -> String {
  @json.to_json(rank(decode(raw), date)).stringify() catch {
    e => @json.to_json({ "error": e.to_string() }).stringify()
  }
}

///|
test "urgent leads first and reject duplicate IDs" {
  let a = example()
  let b = { ..a, id: "b", deadline: "2027-01-03", }
  let c = { ..a, id: "c", deadline: "2027-01-02", state: "unknown", }
  let sorted = rank([a, b, c], "2027-01-01")
  assert_eq(sorted[0].item.id, "b")
  assert_eq(sorted[2].item.id, "c")
  assert_true(
    evaluate(@json.to_json([a, a]).stringify(), "2027-01-01").contains(
      "重复任务",
    ),
  )
  assert_true(evaluate("[{}]", "2027-01-01").contains("error"))
}
