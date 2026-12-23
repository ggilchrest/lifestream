import assert from 'node:assert/strict';

// These fixtures seed private history from Control before Daily mounts. Use
// Daily's own first-use operation and the browser key shared by both pages.
export async function startPersonalDesktop(page) {
  const admitted = await page.evaluate(async()=>{
    const key='lifestream.endpoint-key.v1';
    const bindingKey=localStorage.getItem(key)??crypto.randomUUID();
    localStorage.setItem(key,bindingKey);
    const auth=window.lifestreamAuth;
    const value=await auth.request('/api/runtime/v1/audience/desktop',{
      operation:'start',browser:{bindingKey,pendingLock:false}
    },true);
    const session=await auth.request('/api/runtime/v1/session-context');
    return value.privateAllowed===true&&session.revision>0;
  });
  assert.equal(admitted,true);
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');
}
