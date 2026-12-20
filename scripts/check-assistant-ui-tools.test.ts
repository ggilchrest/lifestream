import test from "node:test";
import assert from "node:assert/strict";
import { clearAssistantUiScope, renderAssistantDocument, runAssistantUiTool } from "../apps/server/src/runtime/assistant-ui-tools.ts";

const scope = (principalId = "fixture-principal", sessionId = "fixture-session") => ({
  principalId, sessionId, signal: AbortSignal.timeout(40_000),
});
test("approved document admission denies unconfigured and private origins", async () => {
  const original = process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS;
  try {
    process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS = "https://docs.python.org,https://127.0.0.1";
    await assert.rejects(runAssistantUiTool("browse_document", { url: "https://other.invalid/" }, scope()), /not approved/);
    await assert.rejects(runAssistantUiTool("browse_document", { url: "https://127.0.0.1/" }, scope()), /address not approved/);
    await assert.rejects(runAssistantUiTool("browse_document", { url: "http://docs.python.org/" }, scope()), /not approved/);
    await assert.rejects(runAssistantUiTool("browse_document", { url: "https://127.0.0.1/" }, { ...scope(), approvedDocumentOrigins: ["https://127.0.0.1"] }), /address not approved/);
    await assert.rejects(runAssistantUiTool("browse_document", { url: "https://other.invalid/", approvedDocumentOrigins: ["https://other.invalid"] }, scope()), /Invalid tool arguments/);
    await assert.rejects(runAssistantUiTool("browse_document", { url: "https://docs.python.org/", command: "invalid" }, scope()), /Invalid tool arguments/);
  } finally {
    if (original === undefined) delete process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS;
    else process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS = original;
  }
});
test("actual isolated Chromium reads fixture text and relative document links", async () => {
  const result = await renderAssistantDocument({
    url: "https://docs.python.org/fixture/index.html",
    html: '<h1>Fixture document</h1><p>Ordinary reference text.</p><a href="next.html">Next page</a><script>document.body.textContent="unexpected script";</script><iframe src="https://invalid.invalid"></iframe>',
    plain: false,
  }, scope().signal);
  assert.match(result.text, /Fixture document/);
  assert.match(result.text, /Ordinary reference text/);
  assert.doesNotMatch(result.text, /unexpected script/);
  assert.deepEqual(result.links, [{ label: "Next page", url: "https://docs.python.org/fixture/next.html" }]);
});
test("real isolated desktop operates Notes and Calculator across calls and scopes", async () => {
  const a = scope();
  const b = scope("different-principal", a.sessionId);
  const c = scope(a.principalId, "different-session");
  const draft = "Fixture draft\nUnicode: caf\u00e9 \u{1F408}";
  const ui = async (arg: unknown, current = a) =>
    JSON.parse(await runAssistantUiTool("use_virtual_computer", arg, current));
  try {
    const initial = await ui({ action: "observe" });
    assert.equal(initial.app, "notes");
    assert.equal(initial.text, "");
    assert.ok(initial.controls.some((control: { id: string }) => control.id === "notes.editor"));
    await ui({ action: "open", app: "notes" });
    await ui({ action: "click", target: "notes.editor" });
    assert.equal((await ui({ action: "type", text: draft })).text, draft);
    assert.equal((await ui({ action: "type", text: " more" })).text, draft + " more");
    assert.equal((await ui({ action: "open", app: "calculator" })).app, "calculator");
    await assert.rejects(ui({ action: "click", target: "notes.clear" }), /Control not visible/);
    await ui({ action: "click", target: "calculator.expression" });
    await ui({ action: "type", text: "(12 + 3) * 2" });
    assert.equal((await ui({ action: "click", target: "calculator.equals" })).result, "30");
    assert.equal((await ui({ action: "observe" })).result, "30");
    await assert.rejects(ui({ action: "type", text: "invalid" }), /Invalid arithmetic input/);
    assert.equal((await ui({ action: "open", app: "notes" })).text, draft + " more");
    assert.equal((await ui({ action: "open", app: "calculator" })).result, "30");
    await ui({ action: "click", target: "calculator.clear" });
    await ui({ action: "type", text: "1/0" });
    assert.equal((await ui({ action: "click", target: "calculator.equals" })).result, "Invalid arithmetic");
    await ui({ action: "open", app: "notes" });
    assert.equal((await ui({ action: "observe" }, b)).text, "");
    assert.equal((await ui({ action: "observe" }, c)).text, "");
    await assert.rejects(ui({ action: "type", text: "x".repeat(4097) }), /Invalid desktop text/);
    assert.equal((await ui({ action: "click", target: "notes.clear" })).text, "");
    const pending = ui({ action: "type", text: "cancelled draft" });
    await assert.rejects(ui({ action: "observe" }), /busy/);
    clearAssistantUiScope(a);
    await assert.rejects(pending);
    assert.equal((await ui({ action: "observe" })).text, "");
    await ui({ action: "open", app: "calculator" });
    await ui({ action: "type", text: "8+9" });
    assert.equal((await ui({ action: "click", target: "calculator.equals" })).result, "17");
    clearAssistantUiScope(a);
    assert.equal((await ui({ action: "observe" })).app, "notes");
    assert.equal((await ui({ action: "open", app: "calculator" })).result, "");
    const cancelled = { ...a, signal: AbortSignal.abort() };
    await assert.rejects(ui({ action: "observe" }, cancelled));
  } finally { for (const s of [a, b, c]) clearAssistantUiScope(s); }
});
if (process.env.LIFESTREAM_UI_PUBLIC_DOC_SMOKE === "1") {
  test("approved public documentation fetch and returned-link follow", async () => {
    const old = process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS;
    process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS = "";
    try {
      const granted = { ...scope(), approvedDocumentOrigins: ["https://docs.python.org"] };
      const initial = JSON.parse(await runAssistantUiTool("browse_document", { url: "https://docs.python.org/3/tutorial/index.html" }, granted));
      assert.match(initial.text, /Python Tutorial/);
      const link = initial.links.find((entry: { url: string }) => entry.url.includes("/tutorial/appetite.html"));
      assert.ok(link);
      const next = JSON.parse(await runAssistantUiTool("browse_document", { url: link.url }, granted));
      assert.match(next.text, /Whetting Your Appetite/);
      await assert.rejects(runAssistantUiTool("browse_document", { url: link.url }, scope()), /not approved/);
    } finally {
      if (old === undefined) delete process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS;
      else process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS = old;
    }
  });
}
