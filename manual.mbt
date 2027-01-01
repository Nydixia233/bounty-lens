///|
/// Treat a dated, manually verified list differently from a live feed.
#derive(@json.FromJson)
struct Notes {
  checked : String
  items : Array[Listing]
}

///|
pub fn checked_items(raw : String, date : String) -> Array[Listing] raise {
  let notes : Notes = @json.from_json(@json.parse(raw))
  let elapsed = day_number(date) - day_number(notes.checked)
  if elapsed < 0 {
    fail("人工核验时间晚于扫描时间")
  }
  let rows = []
  for item in notes.items {
    let mut state = item.state
    if elapsed > 7 && state == "open" {
      state = "unknown"
    }
    let prefix = "人工核验于 " + notes.checked + "。"
    let detail = if elapsed > 7 {
      prefix + "记录超过 7 天，需回原页复核。" + item.detail
    } else {
      prefix + item.detail
    }
    rows.push({ ..item, state, detail, })
  }
  rows
}

///|
#export_name("manual")
pub fn manual(raw : String, date : String) -> String {
  @json.to_json(checked_items(raw, date)).stringify() catch {
    e => @json.to_json({ "error": e.to_string() }).stringify()
  }
}

///|
test "stale hand-picked items expire without reviving a closed listing" {
  let a = example()
  let closed = { ..a, id: "b", state: "closed", }
  let raw = "{\"checked\":\"2027-01-01\",\"items\":" +
    @json.to_json([a, closed]).stringify() +
    "}"
  assert_eq(checked_items(raw, "2027-01-08")[0].state, "open")
  let items = checked_items(raw, "2027-01-09")
  assert_eq(items[0].state, "unknown")
  assert_eq(items[1].state, "closed")
  assert_true(manual(raw, "2026-12-31").contains("error"))
}
