// Generated exclusively from digest-verified PWCE public incident contracts.
const freeze=<T>(v:T):T=>{if(v&&typeof v==='object'){for(const child of Object.values(v))freeze(child);Object.freeze(v);}return v;};
export const EXPECTED_PWCE_REVIEW_BUNDLE=freeze({
  "profileId": "pwce-incident-review.v1",
  "profileVersion": "1.0.0",
  "bundleId": "pwce-incident-review.bundle.v1",
  "bundleVersion": "1.0.0",
  "routes": {
    "bundle": "/gateway/v1/incidents/review/bundle",
    "current": "/gateway/v1/incidents/review/current"
  },
  "operations": [
    "incident.review.current"
  ],
  "requires": {
    "bundleId": "pwce-incident-evidence.bundle.v1",
    "bundleDigest": "04a53ca17bcfa9b37d6863c0612675cb590ea48e1c5b2228b498a716cb54cfc4"
  },
  "authentication": {
    "contractHeader": "X-PWCE-Review-Contract",
    "agentBearerRequired": true,
    "authorityContextRequired": true,
    "scopedSiteRequired": true
  },
  "maximumRequestBytes": 8192,
  "maximumResponseBytes": 1024,
  "maximumReviewMs": 2500,
  "semantics": {
    "view": "Use the same authority, world, site, Assistant, endpoint, audience and ordered participants as the original list of up to twenty incidents.",
    "comparison": "metadataDigest is the SHA-256 hex digest of the UTF-8 JSON.stringify serialization of the incident evidence v1 list's incidents array in received order. Withhold any changed or invalid view.",
    "time": "Subtract elapsed request time from validForMs. Never keep a view past the earliest local, authority, request, evidence or review deadline. Every media request still requires separate authorization.",
    "access": "No new capture, retry, grant, media or incident content is provided. Refuse when this extension is unavailable. Existing v1 readers remain independent."
  },
  "digestAlgorithm": "sha256-ordered-path-bytes-v1",
  "bundleDigest": "72d3985da33041982d868d817ea28a8fc084942f8cda40c80e0b353c549f06f7",
  "artifacts": [
    {
      "path": "contracts/incident-review/profile.json",
      "sha256": "c7b217dfef0f47b3f6eabe4951d9da1d98a77a5f7324d1330ad17144c81dceaf"
    },
    {
      "path": "contracts/incident-review/request.schema.json",
      "sha256": "6186330d986904490bc736a11de80120d4e7cfc4c6b92b32480d66c607be59d7"
    },
    {
      "path": "contracts/incident-review/response.schema.json",
      "sha256": "1ec4f364fdef781f6c385c8e8532f99198c97b4ff4f102c3b6cbd1c20f6ad80c"
    },
    {
      "path": "contracts/incident-review/fixtures.json",
      "sha256": "ac32063f766c65aabebbc66fbbd36f59e3d0db8e61c655d01aaff768e499e87a"
    }
  ]
});
export const PWCE_REVIEW_REQUEST_SCHEMA=freeze({
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://pwce.local/contracts/incident-review-request-1.0.0.schema.json",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "operation",
    "authorityContextRef",
    "siteRef",
    "worldRef",
    "executionEnvironmentRef",
    "deadline",
    "assistantRef",
    "endpointRef",
    "participantRefs",
    "audienceRef",
    "metadataDigest"
  ],
  "properties": {
    "operation": {
      "const": "incident.review.current"
    },
    "authorityContextRef": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "siteRef": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "worldRef": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "executionEnvironmentRef": {
      "const": "normal"
    },
    "deadline": {
      "type": "string",
      "format": "date-time"
    },
    "assistantRef": {
      "anyOf": [
        {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        {
          "type": "null"
        }
      ]
    },
    "endpointRef": {
      "anyOf": [
        {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        {
          "type": "null"
        }
      ]
    },
    "participantRefs": {
      "type": "array",
      "maxItems": 32,
      "uniqueItems": true,
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "audienceRef": {
      "anyOf": [
        {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        {
          "type": "null"
        }
      ]
    },
    "metadataDigest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    }
  }
});
export const PWCE_REVIEW_RESPONSE_SCHEMA=freeze({
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://pwce.local/contracts/incident-review-response-1.0.0.schema.json",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "profileId",
    "profileVersion",
    "metadataDigest",
    "validForMs",
    "mediaAllowed"
  ],
  "properties": {
    "profileId": {
      "const": "pwce-incident-review.v1"
    },
    "profileVersion": {
      "const": "1.0.0"
    },
    "metadataDigest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    },
    "validForMs": {
      "type": "integer",
      "minimum": 1,
      "maximum": 2500
    },
    "mediaAllowed": {
      "type": "boolean"
    }
  }
});
