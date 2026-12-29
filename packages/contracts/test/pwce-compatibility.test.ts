import assert from "node:assert/strict"; import { test } from "node:test"; import { createPwceConsumerPin, validatePwceConsumerPin } from "../src/pwce/compatibility-lock.ts";
test("pins the published PWCE bundle and required core operations", () => { const pin = createPwceConsumerPin("adapter-revision"); validatePwceConsumerPin(pin); assert.equal(pin.pwceBundle.bundleDigest, "32c555ba675b61b4c1ec82245e314a8f6ca537484defbeb48b9fe1b6bdf4e2e2"); assert.equal(pin.pwceBundle.artifacts.length, 7); assert.ok(pin.requiredOperations.includes("authority.authorizeDispatch")); assert.ok(pin.requiredOperations.includes("trace.publish")); });
test("rejects changed bundle digest, mapping, client, revision, and operation coverage", () => { const pin = createPwceConsumerPin("adapter-revision"); assert.throws(() => validatePwceConsumerPin({ ...pin, pwceBundle: { ...pin.pwceBundle, artifacts: [{ ...pin.pwceBundle.artifacts[0], sha256: "changed" }] } }), /digest/); assert.throws(() => validatePwceConsumerPin({ ...pin, pwceBundle: { ...pin.pwceBundle, generatedClientSha256: "changed" } }), /digest/); assert.throws(() => validatePwceConsumerPin({ ...pin, requiredOperations: ["context.query"] }), /operation/); assert.throws(() => validatePwceConsumerPin({ ...pin, lifestreamProfile: { ...pin.lifestreamProfile, profileVersion: "2.0.0" } }), /profile/); assert.throws(() => validatePwceConsumerPin({ ...pin, lifestreamProfile: { ...pin.lifestreamProfile, mappingSchemaSha256: "changed" } }), /mapping digest/); assert.throws(() => validatePwceConsumerPin({ ...pin, lifestreamProfile: { ...pin.lifestreamProfile, fixtureSha256: "changed" } }), /mapping digest/); assert.throws(() => validatePwceConsumerPin({ ...pin, adapterRevision: " " }), /revision/); });

import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
test("the consumer pin is reproducible from the published mapping fixture and prepared-context schema",()=>{
  const expected=createPwceConsumerPin("test").lifestreamProfile;
  const sha=(path:string)=>createHash("sha256").update(readFileSync(new URL(path,import.meta.url))).digest("hex");
  assert.equal(sha("../src/schemas/prepared-context.schema.json"),expected.mappingSchemaSha256);
  assert.equal(sha("./fixtures/pwce-mapping.v1.json"),expected.fixtureSha256);
});
