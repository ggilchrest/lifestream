// Create through the same form a signed-in administrator uses.
export async function createAssistant(page, name = 'Example Assistant') {
  await page.locator('#new-assistant').click();
  await page.locator('#assistant-name').fill(name);
  await page.locator('#assistant-create').click();
  await page.locator('#new-assistant-dialog').waitFor({state:'hidden'});
  await page.waitForFunction(() => document.querySelector('#result').textContent.includes('Assistant created'));
}
