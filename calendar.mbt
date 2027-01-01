///|
/// Gregorian day number for comparing Beijing calendar dates. Reject invalid dates.
pub fn day_number(iso : String) -> Int32 raise {
  if iso.length() != 10 || iso[4:5] != "-" || iso[7:8] != "-" {
    fail("日期格式应为 YYYY-MM-DD：" + iso)
  }
  for i, c in iso {
    if i != 4 && i != 7 && (c < '0' || c > '9') {
      fail("日期含非数字：" + iso)
    }
  }
  let year = @string.parse_int(iso[:4])
  let month = @string.parse_int(iso[5:7])
  let day = @string.parse_int(iso[8:])
  if year < 1 || month < 1 || month > 12 {
    fail("无效年月：" + iso)
  }
  let leap = year % 400 == 0 || (year % 4 == 0 && year % 100 != 0)
  let lengths = [
    31,
    if leap {
      29
    } else {
      28
    },
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ]
  if day < 1 || day > lengths[month - 1] {
    fail("无效日期：" + iso)
  }
  let y = year - 1
  let mut days = 365 * y + y / 4 - y / 100 + y / 400 + day
  for i in 0..<(month - 1) {
    days += lengths[i]
  }
  days
}

///|
test "leap years and year boundaries" {
  assert_eq(day_number("2028-03-01") - day_number("2028-02-28"), 2)
  assert_eq(day_number("2100-03-01") - day_number("2100-02-28"), 1)
  assert_eq(day_number("2027-01-01") - day_number("2026-12-31"), 1)
  for
    date in [
      "2027-2-01", "2027-02-29", "0000-00-00", "2027-01-32", "2027-+1-01",
    ] {
    let bad = try {
      ignore(day_number(date))
      false
    } catch {
      _ => true
    }
    assert_true(bad)
  }
}
