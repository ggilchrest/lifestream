import assert from "node:assert/strict";
import { test } from "node:test";
import { compileRelationshipContext, formatPreparedRelationshipContext, type RelationshipContextRecord } from "../src/context/builder.ts";
import { scoreEligibleContext } from "../src/context/lexical-score.ts";

test("ordered lexical scores retain original JavaScript Unicode and duplicate semantics", () => {
  const oldTerms = (value: string) => new Set((value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(word => !["the", "and", "that", "this", "with", "for", "are", "was", "user", "prefers", "please", "about", "explain"].includes(word)));
  const request = "THE Café cafe\u0301 ΑΒΣ 𐐀𐐁𐐂 １２３ İSTANBUL 𐐀𐐁𐐂 \uD800 python";
  const strings = ["café CAFÉ", "cafe\u0301", "ΑΒΣ", "𐐨𐐩𐐪", "１２３", "İstanbul", "python python", "", "the and", "no_match", "\uD800"];
  const rows = Array.from({ length: 263 }, (_, i) => ({ content: strings[i % strings.length]! }));
  for (const input of [request, "", "x".repeat(7999) + "𐐀" + request, request.repeat(200)]) {
    const query = oldTerms(input.slice(0, 8000));
    assert.deepEqual(scoreEligibleContext(input, rows), rows.map(row => [...oldTerms(row.content)].filter(word => query.has(word)).length));
  }
});

test("lexical compute retains compiled view and prompt bytes across selection and revocation", () => {
  const record = (id: string, content: string): RelationshipContextRecord => ({
    id, content, revision: 1, sourceFamily: "synthetic", status: "approved", use: "relevant", personalization: true, mention: true,
  });
  const records = [
    record("z", "Café Café"), record("a", "CAFÉ"), record("strong", "Café python"),
    record("astral", "𐐀𐐁𐐂"), record("decomposed", "cafe\u0301"), record("irrelevant", "Clock"),
    { ...record("denied", "Café python SECRET"), mention: false },
    { ...record("expired", "Café python SECRET"), expiresAt: new Date(999).toISOString() },
    { ...record("pending", "Café python SECRET"), status: "pending" },
    { ...record("oversized", "Café ".repeat(801)) },
    { ...record("mandatory", "Keep responses concise"), use: "correction" as const },
  ];
  const input = { records, userInput: "Café python 𐐨𐐩𐐪", audienceScope: "authenticatedSession" as const, profileRevision: "p", relationshipRevision: "r", configurationRevision: "c", now: 1000 };
  const compare = (value: Parameters<typeof compileRelationshipContext>[0]) => {
    const selected = compileRelationshipContext(value);
    const repeat = compileRelationshipContext(value);
    assert.deepEqual(repeat, selected);
    assert.deepEqual(Buffer.from(formatPreparedRelationshipContext(repeat)), Buffer.from(formatPreparedRelationshipContext(selected)));
    return selected;
  };
  const first = compare(input);
  assert.equal(first.relevantContext[0]?.id, "strong");
  assert.ok(first.relevantContext.findIndex(row => row.id === "a") < first.relevantContext.findIndex(row => row.id === "z"));
  assert.doesNotMatch(formatPreparedRelationshipContext(first), /SECRET/u);
  assert.deepEqual(first.omissions.filter(row => ["denied", "expired", "pending", "oversized"].includes(row.id)).map(row => row.id), ["denied", "expired", "oversized", "pending"]);
  const revoked = compare({ ...input, records: records.map(row => row.id === "strong" ? { ...row, status: "revoked", revision: 2 } : row) });
  assert.ok(revoked.omissions.some(row => row.id === "strong" && row.revision === 2 && row.reason === "lifecycle revoked"));
  assert.ok(!revoked.relevantContext.some(row => row.id === "strong"));
  assert.deepEqual(compare({ ...input, audienceScope: "unknown" }).selections, []);
});
