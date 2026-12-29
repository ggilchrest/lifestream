# Daily workspace

Start at `/daily/`. Sign in with your own account. On a private personal endpoint the composer opens when chat access is available. An explicit lock or contrary audience information takes priority. Return to an eligible private context before reading messages on a shared display.

## Getting around

- Choose New chat or search and select a saved conversation. Pinned and Recent show the selected chat. The separate account control remains available before you select an Assistant.
- Use Assistants or Library to inspect settings without switching the active chat. To use a different Assistant, choose the explicit chat action. Escape dismisses Settings through the same unsaved-changes check as Close.
- Tab to the skip links to reach navigation, the composer or the active panel. In the activity tab list use the arrow keys, Home and End. In a narrow window, use the Activity control and Back to conversation. Closing a panel changes the layout only.
- Drag a separator, or focus it and use the left and right arrows. Home and End go to the current limits. Navigation starts at 256 CSS pixels and can span 220 to 320. When space runs short, the shell folds navigation away first, then shows one working pane at a time.
- Choose Reset layout in Settings to recover the default widths. Theme follows the system until changed. Widths and appearance apply to this device profile and user context. If browser storage fails, changes apply to this visit only. The preference record excludes drafts, chat text and permissions.
- Scroll up to read earlier messages. Jump to latest message appears when the latest message is out of view. The reading position stays with the visible message as lines wrap. Choosing a conversation or changing account retires the previous display. Drafts are local to the current authorized session.

## Reminders on a shared display

Only an eligible display can offer a reminder. Scroll the card into view and wait for its actions to become available. A hidden, covered or offscreen card does not count as shown. If the audience changes, private details and their controls disappear. An authorized shared display may still show a generic notice.

Choose **Done** to complete the task or **Dismiss** to acknowledge only this occurrence. Neither action sends the draft in the message box.

## Reproducing the shell checks

Use a disposable local profile. Set `PLAYWRIGHT_MODULE` to the installed Playwright entry point. Chrome is the default. Set `DESKTOP_TEST_ENGINE` to `firefox` or `webkit` for the matching browser build in the workspace fixture. The separate chat timeline test uses Chrome. Set `DAILY_AXE_SOURCE` to the local axe-core script to include automated accessibility checks.

```sh
node --experimental-vm-modules --experimental-transform-types --test apps/daily-web/test/desktop-shell-browser.test.mjs apps/daily-web/test/chat-timeline.test.mjs
```

Optional `DAILY_SHELL_EVIDENCE` saves screenshots of synthetic profiles outside the repository. These checks exercise browser behavior. A browser engine run does not establish native screen-reader, physical input, a connected desktop host or release acceptance.
