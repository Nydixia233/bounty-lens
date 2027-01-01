///|
/// A single public listing. Monetary labels are verbatim, never converted between currencies.
#derive(ToJson, @json.FromJson)
pub(all) struct Listing {
  id : String
  source : String
  title : String
  url : String
  reward : String
  payout : String
  evidence : String
  ai : String
  fee : String
  state : String
  date : String
  deadline : String
  proposals : Int32
  detail : String
  next : String
}

///|
/// Parse one batch. An invalid field fails the whole source instead of silently defaulting it.
pub fn decode(raw : String) -> Array[Listing] raise {
  @json.from_json(@json.parse(raw))
}
