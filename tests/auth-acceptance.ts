import { strict as assert } from 'node:assert';
import { withIntegrationContext } from './helpers/integration-context';
import { runAuthAcceptance } from './integration/auth-acceptance';
const completed = await withIntegrationContext(runAuthAcceptance);
assert.equal(completed.length, 5);
console.log(`真实MySQL认证专项：${completed.length}组通过`);
