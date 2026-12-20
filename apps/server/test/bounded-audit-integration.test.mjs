import {audit,createAudit} from '../src/runtime/bounded-audit.mjs';import {AudioSession} from '../src/runtime/audio.ts';
import {registerCases} from './bounded-audit-integration-cases.mjs';
registerCases({audit,createAudit,AudioSession});
