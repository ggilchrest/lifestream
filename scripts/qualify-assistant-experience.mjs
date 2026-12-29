#!/usr/bin/env node
// Offline only. Never contact a host, read audio or write a release decision.
import {openSync,readFileSync,closeSync,constants,fstatSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {benchmarkAssistant} from "../packages/performance/src/assistant.ts";

export function evaluateAssistant(record) {
  if (record?.schema !== "assistant-timing/1" || Object.keys(record).length !== 3)
    throw Error("expected one assistant-timing/1 record");
  return benchmarkAssistant(record.environment,record.attempts);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  let descriptor;
  try {
    if (process.argv.length !== 3) throw Error("expected a path");
    descriptor=openSync(process.argv[2],constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const file=fstatSync(descriptor);
    if (!file.isFile() || !file.size || file.size>32*1024*1024) throw Error("bounded regular file required");
    const input=readFileSync(descriptor,"utf8");
    const report=evaluateAssistant(JSON.parse(input));
    console.log(JSON.stringify(report,null,2));
    process.exitCode=report.status === "failed" ? 1 : report.status === "incompleteEvidence" ? 2 : 0;
  } catch {
    console.error("Invalid timing input. Supply a bounded assistant-timing/1 file with redacted, correlated observations.");
    process.exitCode=3;
  } finally {
    if (descriptor!==undefined) closeSync(descriptor);
  }
}
