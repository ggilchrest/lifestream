// Public read-only dependency declaration for the composition runner.
// Validate the checked-in mapping bytes before any connection or startup.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createPwceConsumerPin,validatePwceConsumerPin} from '../packages/contracts/src/pwce/compatibility-lock.ts';
import {EXPECTED_PWCE_CAPABILITY_BUNDLE as capability} from '../packages/providers-pwce/src/capability-bundle.ts';
import {EXPECTED_PWCE_DISPATCH_BUNDLE as dispatch} from '../packages/providers-pwce/src/dispatch-bundle.ts';
import {EXPECTED_PWCE_ADMISSION_BUNDLE as admission} from '../packages/providers-pwce/src/admission-bundle.ts';
import {EXPECTED_PWCE_INVOCATION_BUNDLE as invocation} from '../packages/providers-pwce/src/invocation-bundle.ts';
import {EXPECTED_PWCE_ADMISSION_RECOVERY_BUNDLE as admissionRecovery} from '../packages/providers-pwce/src/admission-recovery-bundle.ts';
import {EXPECTED_PWCE_APPROVAL_RECOVERY_BUNDLE as approvalRecovery} from '../packages/providers-pwce/src/approval-recovery-bundle.ts';

const revision=process.argv[2];
if(process.argv.length!==3||!/^[0-9a-f]{40}$/.test(revision)||/^0+$/.test(revision))
  throw Error('Supply the consumer source revision');
const pin=createPwceConsumerPin(revision);
const digest=async file=>createHash('sha256').update(await readFile(new URL('../packages/contracts/'+file,import.meta.url))).digest('hex');
validatePwceConsumerPin({...pin,lifestreamProfile:{...pin.lifestreamProfile,
  mappingSchemaSha256:await digest('src/schemas/prepared-context.schema.json'),
  fixtureSha256:await digest('test/fixtures/pwce-mapping.v1.json')}});
const extensions=[capability,dispatch,admission,invocation,admissionRecovery,approvalRecovery]
  .map(({bundleId,bundleVersion,bundleDigest})=>({bundleId,bundleVersion,bundleDigest}));
process.stdout.write(JSON.stringify({pin,extensions})+'\n');
