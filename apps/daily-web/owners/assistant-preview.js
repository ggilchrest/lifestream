// Keep the same canvas and media controls mounted. The renderer already observes
// its canvas size, including changes to pane width and preview height.
export function installAssistantPreview() {
  const toggle = document.getElementById('toggle-assistant-preview');
  const tools = document.getElementById('assistant-tools');
  toggle.addEventListener('click', () => {
    const expand = toggle.getAttribute('aria-expanded') !== 'true';
    const label = expand ? 'Collapse Assistant preview' : 'Expand Assistant preview';
    toggle.setAttribute('aria-expanded', String(expand));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    tools.hidden = expand;
  });
}
