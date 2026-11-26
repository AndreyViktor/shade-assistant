struct CriticalTermMetric: Codable, Equatable {
  let expected: Int
  let missed: Int
  let extra: Int

  static func evaluate(terms: [[String]], reference: String, hypothesis: String) throws
    -> CriticalTermMetric?
  {
    guard !terms.isEmpty else { return nil }
    let referenceWords = WordErrorMetric.normalizedWords(reference)
    let hypothesisWords = WordErrorMetric.normalizedWords(hypothesis)
    var expected = 0
    var missed = 0
    var extra = 0
    for term in terms {
      let referenceCount = occurrences(of: term, in: referenceWords)
      guard referenceCount > 0 else { throw EvaluationFailure.invalidArguments }
      let hypothesisCount = occurrences(of: term, in: hypothesisWords)
      expected += referenceCount
      missed += max(0, referenceCount - hypothesisCount)
      extra += max(0, hypothesisCount - referenceCount)
    }
    return CriticalTermMetric(expected: expected, missed: missed, extra: extra)
  }

  private static func occurrences(of term: [String], in words: [String]) -> Int {
    words.indices.count { words[$0...].starts(with: term) }
  }
}
