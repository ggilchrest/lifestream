// Generated from the optional public person location contract.
const freeze=<T>(v:T):T=>{if(v&&typeof v==='object'){for(const item of Object.values(v))freeze(item);Object.freeze(v);}return v;};
export const locationBundle=freeze({
  "bundleId": "pwce-person-location.bundle.v1",
  "bundleVersion": "1.0.0",
  "profileId": "pwce-person-location.v1",
  "profileVersion": "1.0.0",
  "requires": {
    "bundleId": "pwce-object-assistance.bundle.v1",
    "bundleVersion": "1.0.1",
    "bundleDigest": "d0feefda7aac62880225671badbb4b3aeb957781016e71c9f65ee51396fa6405"
  },
  "property": "person.currentLocation",
  "purpose": "roomFollowing",
  "maxAgeMs": 60000,
  "operations": [
    "context.query",
    "watch.create",
    "watch.check",
    "watch.renew",
    "watch.release"
  ],
  "confidenceMeaning": "associationProbability",
  "sourceLease": "liveGeneration",
  "requiresProjectionRevision": true,
  "digestAlgorithm": "sha256-ordered-path-bytes-v1",
  "bundleDigest": "4a3909a3ed0647b02027d4a29d5bc3115cfe2536ec26d37e1973ca6d9e6e0388",
  "artifacts": [
    {
      "path": "contracts/person-location/profile.json",
      "sha256": "b68efd00033bb821875c9557986955ebb82844053bec64afcc8b7b645992af08"
    },
    {
      "path": "contracts/person-location/value.schema.json",
      "sha256": "9c9f1dfc3ece17ec4f9cd768d3fa8efd7b7683e883f159103bba1cb096289c3c"
    },
    {
      "path": "contracts/person-location/fixtures.json",
      "sha256": "ced6f1fa8a92feb6b0ef839e9ed57328167f81bc34861088b9e61e60e1235784"
    }
  ]
} as const);
export const locationSchema=freeze({
  "oneOf": [
    {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "profileId": {
          "const": "pwce-person-location.v1"
        },
        "profileVersion": {
          "const": "1.0.0"
        },
        "bundleDigest": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "state": {
          "const": "qualified"
        },
        "spaceRef": {
          "type": "string",
          "pattern": "^[a-z0-9][a-z0-9._-]{0,63}$"
        }
      },
      "required": [
        "profileId",
        "profileVersion",
        "bundleDigest",
        "state",
        "spaceRef"
      ]
    },
    {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "profileId": {
          "const": "pwce-person-location.v1"
        },
        "profileVersion": {
          "const": "1.0.0"
        },
        "bundleDigest": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "state": {
          "const": "qualified"
        },
        "spaceRef": {
          "type": "string",
          "pattern": "^[a-z0-9][a-z0-9._-]{0,63}$"
        },
        "confidence": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "confidenceMeaning": {
          "const": "associationProbability"
        }
      },
      "required": [
        "profileId",
        "profileVersion",
        "bundleDigest",
        "state",
        "spaceRef",
        "confidence",
        "confidenceMeaning"
      ]
    },
    {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "profileId": {
          "const": "pwce-person-location.v1"
        },
        "profileVersion": {
          "const": "1.0.0"
        },
        "bundleDigest": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "state": {
          "enum": [
            "ambiguous",
            "unavailable"
          ]
        }
      },
      "required": [
        "profileId",
        "profileVersion",
        "bundleDigest",
        "state"
      ]
    }
  ]
} as const);
export const locationFixtures=freeze({
  "values": [
    {
      "state": "qualified",
      "spaceRef": "hall"
    },
    {
      "state": "qualified",
      "spaceRef": "shop",
      "confidence": 0.91,
      "confidenceMeaning": "associationProbability"
    },
    {
      "state": "ambiguous"
    },
    {
      "state": "unavailable"
    }
  ],
  "invalid": [
    {
      "state": "ambiguous",
      "spaceRef": "hall"
    },
    {
      "state": "qualified",
      "spaceRef": "hall",
      "confidence": 1
    },
    {
      "state": "qualified",
      "spaceRef": "shop",
      "confidence": 1.5,
      "confidenceMeaning": "associationProbability"
    },
    {
      "state": "qualified",
      "spaceRef": "shop",
      "confidence": 1,
      "confidenceMeaning": "unspecified"
    }
  ]
} as const);
