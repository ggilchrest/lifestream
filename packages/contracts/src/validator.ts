import { createRequire } from "node:module";
import { isMainThread, workerData } from 'node:worker_threads';
import type { ErrorObject } from "ajv";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ValidationError } from "./errors.js";

type ValidateFunction = ((value: unknown) => boolean) & { errors?: ErrorObject[] | null };
type AjvLike = { addSchema(schema: unknown): void; getSchema(id: string): ValidateFunction | undefined };
type AjvConstructor = new (options: { allErrors: boolean; strict: boolean }) => AjvLike;
type AddFormats = (ajv: AjvLike) => void;
const require = createRequire(import.meta.url);
const Ajv2020 = (require("ajv/dist/2020").default ?? require("ajv/dist/2020")) as AjvConstructor;
const addFormats = require("ajv-formats") as AddFormats;
const safeValidationErrors = (errors: readonly ValidationError[] | null | undefined) =>
  (errors ?? []).map(({ instancePath, keyword, message }) => ({ instancePath, keyword, message }));

export type ValidationResult = { valid: boolean; errors: ValidationError[] };
export type ContractValidator = {
  validate(schemaId: string, value: unknown): ValidationResult;
  schemaIds(): string[];
};

const schemaDirectory = join(dirname(fileURLToPath(import.meta.url)), "schemas");
const loadSchemas = (): unknown[] => readdirSync(schemaDirectory)
  .filter((name) => name.endsWith(".schema.json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(schemaDirectory, name), "utf8")) as unknown);

const normalizeErrors = (errors: ErrorObject[] | null | undefined) => safeValidationErrors(
  (errors ?? []).map((error) => ({
    instancePath: error.instancePath,
    keyword: error.keyword,
    message: error.message ?? "validation failed"
  }))
);

// Exported schemas are immutable for this process revision. Share compiled code,
// not caller results or mutable public facades, across repositories and sessions.
// This is a bounded experiment only for the internal Health Answer code
// worker. Normal app/module startup still eagerly compiles every root.
const deferredHealthRoots = !isMainThread && workerData?.healthAnswerValidation === 'registered-roots-on-use/1';
let compiled: { ajv: AjvLike; validators: Map<string, ValidateFunction>; roots:Set<string> } | undefined;
const compiledSchemas = () => {
  if (compiled) return compiled;
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const schemas = loadSchemas();
  for (const schema of schemas) ajv.addSchema(schema);
  const validators = new Map<string, ValidateFunction>();
  const roots=new Set<string>();
  for (const schema of schemas) {
    if (typeof schema === "object" && schema !== null && "$id" in schema && typeof schema.$id === "string") {
      roots.add(schema.$id);
      if(deferredHealthRoots)continue;
      const validator = ajv.getSchema(schema.$id);
      if (!validator) throw new Error(`schema failed to compile: ${schema.$id}`);
      validators.set(schema.$id, validator);
    }
  }
  compiled = { ajv, validators, roots };
  return compiled;
};

export const createContractValidator = (): ContractValidator => {
  const { ajv, validators, roots } = compiledSchemas();
  return {
    validate(schemaId, value) {
      const rootId = schemaId.split("#")[0]!;
      const validator = validators.get(schemaId) ?? (roots.has(rootId) ? ajv.getSchema(schemaId) : undefined);
      if (!validator) return { valid: false, errors: [{ instancePath: "", keyword: "schema", message: "unknown schema" }] };
      const valid = validator(value) as boolean;
      return { valid, errors: valid ? [] : normalizeErrors(validator.errors) };
    },
    schemaIds: () => [...roots].sort()
  };
};

/** Explicit selected synthetic cohort contract. The frozen public 1.0 exports
 * and their ordinary validator inventory remain byte-identical. The selected
 * host validates the additional inert preference on the same parent envelope. */
const selectedDiscoveryApi='https://lifestream.dev/contracts/selected-assistant-discovery-api/1.0.0';
const selectedDiscoveryRecord='https://lifestream.dev/contracts/selected-assistant-discovery-record/1.0.0';
let selectedDiscoveryValidator:AjvLike|undefined;
export function validateSelectedDiscoveryPreferenceEnvelope(definition:'Request'|'Response',value:unknown):ValidationResult {
  if(!selectedDiscoveryValidator){
    const ajv=new Ajv2020({allErrors:true,strict:true});addFormats(ajv);
    const schemas=loadSchemas();for(const schema of schemas)ajv.addSchema(schema);
    const oldApi='https://lifestream.dev/contracts/understanding-api/1.0.0';
    const oldRecord='https://lifestream.dev/contracts/personal-understanding/1.0.0';
    type Schema={ $id:string;$defs:Record<string,{properties:Record<string,unknown>}> };
    const selected=(id:string,newId:string,definition:string)=>{
      const base=schemas.find(s=>!!s&&typeof s==='object'&&'$id' in s&&s.$id===id);
      if(!base)throw Error('selected_discovery_contract_missing');
      const copy=JSON.parse(JSON.stringify(base).replaceAll(oldRecord,selectedDiscoveryRecord).replaceAll(oldApi,selectedDiscoveryApi)) as Schema;
      copy.$id=newId;
      copy.$defs[definition]!.properties.assistantDiscoveryPreference={type:'object',additionalProperties:false,required:['openEndedPublic','readOnlyMailbox','coarseArea','contact','execution'],properties:{openEndedPublic:{type:'boolean'},readOnlyMailbox:{type:'boolean'},coarseArea:{type:'boolean'},contact:{type:'boolean'},execution:{const:'disabled'}}};
      return copy;
    };
    ajv.addSchema(selected(oldRecord,selectedDiscoveryRecord,'UnderstandingConfiguration'));
    ajv.addSchema(selected(oldApi,selectedDiscoveryApi,'Settings'));
    selectedDiscoveryValidator=ajv;
  }
  const validator=selectedDiscoveryValidator.getSchema(selectedDiscoveryApi+'#/$defs/'+definition);
  if(!validator)throw Error('selected_discovery_contract_missing');
  const valid=validator(value);return {valid,errors:valid?[]:normalizeErrors(validator.errors)};
}
