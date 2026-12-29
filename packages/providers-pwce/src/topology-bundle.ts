// Generated from the optional public device inventory contract.
const freeze=<T>(v:T):T=>{if(v&&typeof v==='object'){for(const item of Object.values(v))freeze(item);Object.freeze(v);}return v;};
export const topologyBundle=freeze({
  "bundleId": "pwce-device-topology.bundle.v1",
  "bundleVersion": "1.0.0",
  "profileId": "pwce-device-topology.v1",
  "profileVersion": "1.0.0",
  "requires": {
    "bundleId": "pwce-agent-gateway.bundle.v1",
    "bundleVersion": "1.0.0",
    "bundleDigest": "32c555ba675b61b4c1ec82245e314a8f6ca537484defbeb48b9fe1b6bdf4e2e2"
  },
  "property": "device.topology",
  "purpose": "physicalInventory",
  "maxAgeMs": 30000,
  "operations": [
    "context.query"
  ],
  "sourceLease": "liveGeneration",
  "authority": "none",
  "media": "none",
  "digestAlgorithm": "sha256-ordered-path-bytes-v1",
  "bundleDigest": "248d02d4c372a32cdab8ed097cc6190500bc291ceadcb828311cc51083fec97d",
  "artifacts": [
    {
      "path": "contracts/device-topology/profile.json",
      "sha256": "bd1161482a98ecad9b62018407473ceebc122eeb7eba66d290aaffa2a305e41c"
    },
    {
      "path": "contracts/device-topology/value.schema.json",
      "sha256": "e68c03256f3889a41e25d5ffe6a646f677120dd6229511db0d2451cf3dad32ed"
    },
    {
      "path": "contracts/device-topology/fixtures.json",
      "sha256": "35d187f7fc3275fc43572c90d706f823ec43ab9373e8071a0a2a7622d62c9584"
    }
  ]
} as const);
export const topologySchema=freeze({
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "profileId": {
      "const": "pwce-device-topology.v1"
    },
    "profileVersion": {
      "const": "1.0.0"
    },
    "bundleDigest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1,
      "maximum": 9007199254740991
    },
    "nodes": {
      "type": "array",
      "minItems": 1,
      "maxItems": 16,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "nodeRef": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9._-]{0,63}$"
          },
          "resources": {
            "type": "array",
            "minItems": 1,
            "maxItems": 8,
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "resourceRef": {
                  "type": "string",
                  "pattern": "^[a-z0-9][a-z0-9._-]{0,63}$"
                },
                "kind": {
                  "enum": [
                    "microphone",
                    "speaker",
                    "camera",
                    "display"
                  ]
                },
                "status": {
                  "enum": [
                    "ready",
                    "unavailable"
                  ]
                }
              },
              "required": [
                "resourceRef",
                "kind",
                "status"
              ]
            }
          }
        },
        "required": [
          "nodeRef",
          "resources"
        ]
      }
    }
  },
  "required": [
    "profileId",
    "profileVersion",
    "bundleDigest",
    "revision",
    "nodes"
  ]
} as const);
export const topologyFixtures=freeze({
  "nodes": [
    {
      "nodeRef": "input",
      "resources": [
        {
          "resourceRef": "microphone",
          "kind": "microphone",
          "status": "ready"
        }
      ]
    },
    {
      "nodeRef": "output",
      "resources": [
        {
          "resourceRef": "speaker",
          "kind": "speaker",
          "status": "ready"
        }
      ]
    },
    {
      "nodeRef": "display",
      "resources": [
        {
          "resourceRef": "screen",
          "kind": "display",
          "status": "unavailable"
        }
      ]
    }
  ]
} as const);
