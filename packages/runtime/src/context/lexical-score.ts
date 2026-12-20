const excluded = new Set(["the", "and", "that", "this", "with", "for", "are", "was", "user", "prefers", "please", "about", "explain"]);
const terms = (value: string): Set<string> => {
  const result = new Set<string>();
  for (const word of value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []) {
    if (!excluded.has(word)) result.add(word);
  }
  return result;
};
/** Ordered lexical scores for already eligible relevant records only. */
export function scoreEligibleContext(userInput: string, records: readonly { content: string }[]): number[] {
  const request = terms(userInput.slice(0, 8000));
  return records.map(record => {
    let score = 0;
    for (const term of terms(record.content)) if (request.has(term)) score++;
    return score;
  });
}
