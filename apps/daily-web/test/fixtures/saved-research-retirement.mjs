import assert from 'node:assert/strict';

export async function retireResearchSession(page) {
 const response = page.waitForResponse(candidate =>
  new URL(candidate.url()).pathname === '/api/auth/v1/sign-out' &&
  candidate.request().method() === 'POST');
 const result = await page.evaluate(async () => {
  try {
   await window.lifestreamAuth.request('/api/auth/v1/sign-out', {}, true);
   return {accepted:true};
  } catch (error) {
   return {accepted:false, code:error.code};
  }
 });
 assert.equal((await response).status(), 200);
 // A concurrent current notice may retire the credential before the logout reply.
 assert.ok(result.accepted || result.code === 'authentication_context_changed', JSON.stringify(result));
 const notice = await page.evaluate(async () => {
  try {
   await window.lifestreamAuth.request('/api/auth/v1/session');
   return {accepted:true};
  } catch (error) {
   return {accepted:false, code:error.code, status:error.status, session:!!window.lifestreamAuth.session};
  }
 });
 assert.equal(notice.accepted, false);
 assert.ok(notice.status === 401 && notice.code === 'authentication_required' ||
  notice.code === 'authentication_context_changed' && !notice.session, JSON.stringify(notice));
 await page.waitForFunction(() => !window.lifestreamAuth.session &&
  document.documentElement.dataset.audienceProtected === 'true');
}
