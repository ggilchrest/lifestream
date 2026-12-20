import {audit,createAudit} from '../dist/runtime/bounded-audit.mjs';import {AudioSession} from '../dist/runtime/audio.js';
import {registerCases} from './bounded-audit-integration-cases.mjs';
registerCases({audit,createAudit,AudioSession});
