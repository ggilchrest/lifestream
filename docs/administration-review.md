# Lifestream administration usability review

[Changes and verification](#changes-and-verification) · [Original review](#original-review) · [All 22 destinations](#inventory-and-change-targets) · [Remaining work](#remaining-work)

## Changes and verification

December 22, 2026 · Local implementation and disposable browser tests

The original account workflow had two separate problems. Creating a login did not give the person an Assistant to talk to. Even with access, the first conversation depended on a privacy setup sequence. Testing with a new user also uncovered two ways a successful first reply could disappear from the saved conversation.

### From account creation to the first reply

| Task | Original problem | Current behavior |
|---|---|---|
| Open administration | The signed-in owner saw an empty page until they declared a private audience. | **Users** opens directly from the administrator navigation. No timed declaration, session setup or manual refresh is needed. |
| Create a user | The owner had to find a separate permission action and match internal IDs. | Enter a username and password, check the named starting Assistant, then choose **Create user**. The user list updates automatically. The new account can chat without managing the Assistant. |
| Choose an Assistant | There was no starting assignment. | The only active Assistant is selected automatically. With several, the first active name alphabetically is preselected and can be changed. With none, the form explains that chat access can be added later. No existing assignments change. |
| Correct a password | The same error appeared at both limits. | The form and server use the same character limits. Errors read “Enter at least 12 characters” or “Enter at most 1,024 characters.” |
| Sign in to Daily | A new user was told to save a context preference and unlock a session before typing. | A personal desktop opens directly into text chat when the user has access. No private history is required. An unassigned user gets a specific explanation and **Check access** after an administrator grants it. |
| Return to Daily | Switching windows could leave the message box disabled even though Daily showed **Private session**. | When the window regains focus, Daily checks access again. It keeps the draft and waits for the user to send it. A locked or shared session stays protected. |
| Read the first reply | A denied optional list request could clear the conversation. A pending read could also preserve the empty history after the reply was saved. | Chat access covers the user's own history. Optional lists stay unavailable without permission. After the first text reply, Daily checks saved messages again and keeps the reply through reload. |
| Protect a conversation | A five-minute timer kept interrupting ordinary use. | **Someone joined me** hides private content. A direct declaration such as “I'm not alone” works in text or recognized speech. Automatic evidence of company also protects the display. **Resume private session** returns from a manual share when conditions permit. |

The personal desktop default applies to the signed-in person acting as themselves. It is a software assumption about the room. It does not identify anyone or start a microphone or camera. Explicit locks, saved restrictions and contrary observations take precedence. A manual share is held in server memory for the current sign-in. The phrase check recognizes specific direct statements in English. It cannot infer every way someone might mention company. Speech checks used simulated transcripts.

### Share an Assistant or an appearance

1. As an administrator, open **Users** in the control room or **Share an Assistant** on the Assistant profile.
2. Under **Assistant access**, choose **Edit access** beside the person’s name if the row is closed. Select **Use** beside the Assistant, then **Save**. **Manage** already includes chat and also allows changes to the Assistant for everyone. Conversations remain private to each account.
3. To offer a custom look, the installation owner can choose **Share** beside an installed appearance under **Appearances**. The user picks their own look in [Daily’s appearance settings](presentation-packages.md#share-an-appearance). **Remove access** withdraws that look without changing chat access.

### Daily settings and Assistant profiles

- **General** contains theme, layout reset, chat mode and private chats. Advanced settings start closed. **Assistants** and **Library** use the same dialog. The three tabs remain visible while navigating and scrolling.
- **Settings → General → Save chat history** controls future messages and voice transcripts across the account’s chats. Turning it off keeps existing history. Turning it back on only saves future messages. Earlier choices to stop saving for individual Assistants still apply. To remove a saved message’s text, choose **Delete saved text** on that message.
- **Assistants** shows one name or a dropdown of accessible active Assistants. A person can inspect a different Assistant without moving the current conversation. **Use for chat** appears only for a different choice. The separate access-details button, identifiers and revision table are gone.
- People who can manage an Assistant see labeled fields for its name, identity and speaking style. Names sit side by side on desktop and stack on a narrow screen. The text areas fill the available width. One **Save** updates the active profile. Conflicting edits and uncertain replies are checked before retrying.
- **Library** groups saved memories, research and discovery. Cleanup and infrequently used options are collapsed. Availability depends on the account and installed services.

### Control room

**New Assistant** asks for a name and optional description before creating anything. Cancel leaves the directory unchanged. **Create** makes the named Assistant available. An ordinary name or description edit takes one **Save**. Learning permissions, voice or appearance changes, existing drafts and restoring older versions retain a review step. Technical profile fields and version history are collapsed. Privacy & devices loads its settings file when you open Advanced session settings. You can discard edits without leaving the page.

The control room groups specialist pages under **Advanced**. My profile loads on entry. Records lead with the preference and tuck away extra fields. Import combines file inventory, a snapshot and extraction in **Prepare for review**. The user still decides which information to share. Settings & replies shows the proposed changes automatically. Account and permissions navigation returns to the originating page.

### How to repeat the checks

Use a disposable local instance with synthetic accounts. The [verification record](../implementation/evidence/admin-simplification.json) covers the original simplification checks.

1. Open Users after signing in as an owner. Try a short password, a long Unicode password, a duplicate name and a double submit. Check that one valid submission creates one account with ordinary chat access.
2. Use a fresh browser session for that account. Send a first message immediately. Check the reply in saved messages, share the display, resume private use and reload. Verify the same reply and zero device requests.
3. Switch from General to Assistants to Library and back at desktop and narrow browser widths. Check the tabs, keyboard focus, draft protection and account-specific controls. Save a profile edit, then test a concurrent edit and a lost response.
4. Check that Cancel on New Assistant creates no entry. Create a named Assistant and confirm it is active. Check that an ordinary edit takes one save and a learning permission change needs separate review.
5. In a separate browser profile, check that the recipient can chat, see a shared appearance and select it. Withdraw the appearance and check that chat access remains.
6. Switch windows with a draft in Daily. Return and send once. Turn saving off, send a new message in a second chat and verify earlier history remains available after reopening Daily.

### Remaining work

The original inventory below distinguishes observations and recommendations. The local changes cover the journeys above. The following work remains open.

- Skills still starts with a technical definition. Proposed changes still requires a proposal identifier. Both would benefit from browsable lists.
- Advanced voice comparisons, experiments, diagnostics and some record tools still expose technical choices or manual reloads. Reviewing them is separate from redesigning them.
- No full keyboard-only or 200% zoom audit, physical speech or sensor check, deployment or user acceptance was performed. Narrow Chrome viewports represent responsive web layouts only.

## Original review

**The original interface was difficult to use without help.** A signed-in owner could reach two plausible account pages without finding a way to add a user. The third page initially hid its own navigation. Similar friction appeared throughout the application. People had to know which data to fetch, what a record meant and when to activate it before they could finish ordinary work.

## What was reviewed

On December 22, 2026 an independent reviewer used the pre-change application at `1277189` in a disposable Chrome fixture at 1200 × 1155 CSS pixels. The reviewer used the rendered UI only, signed in as the owner, applied disclosure, selected the five-minute option, refreshed the account list and reviewed all 18 Control room pages, all four Permissions pages, request and grant tabs, Daily settings, privacy and return navigation. The review stopped before saving records or changing grants. The owner's separately supplied screenshots show the password error, creation result, permission change and the empty page after protection resumed.

These are observations of the original desktop experience. No live accounts were used in the fixture. There was no capture, provider activation, deployment, training, assistive technology evaluation or user acceptance. The inventory counts controls on initial unlocked screens, including disabled controls and one file picker. It excludes the four common audience controls, the two common Assistant controls, links and closed sections. These counts measure choices presented across pages. A single task may only use a few of them.

## Highest priorities

1. **High · observed · Administration disappears.** After sign-in the owner landed on Session disclosure. Applying the approved context still left People & context empty except for a heading and Email. Selecting Only me restored the editor. Permissions hid its entire menu on arrival. The original declaration showed an expiry of 4:25:44 PM and its replacement 4:26:44 PM, just one minute apart. Returning caused another blank profile. In Daily, the session said it was unlocked while the conversation said private content was protected. Each surface makes the owner reconcile different states. Test sign-in → users → profile → back, then leave a draft open beyond five minutes. No timer or tab switch should lose work. A real shared audience, explicit lock or lost connection should immediately protect content and explain what happened.
2. **High · observed · No obvious place to add a user.** People & context changes your personal profile. Account & access still displayed Sign in, Recover Owner and Sign out together. Both routes into Permissions opened Capabilities & actions. The path that finally worked was Permissions → Only me → People & access → Accounts. The owner then had to load accounts and match a Principal ID to a long identifier. Put Users in the main navigation and account menu. Load names and access automatically. One submit should add one row with ordinary access to the named Assistant. Test a short password, duplicate name, double submit, zero, one and several Assistants, and a member without administrator privileges. A new login must never silently receive management rights.
3. **High · observed · Configuration crowds out the task.** Conversation placed Send message around pixel 2,230 of a 6,336-pixel page. Appearance, display restart and lip-sync controls came first. Evidence, subscribers and alert rules followed. In Daily the reviewer counted 46 button roles from Settings onward, 17 directory headings, and a checklist with four completed, one missing and seven unavailable tasks. Several optional items offered only Skip. Put the composer and the next useful action first. Open a clean browser at desktop and phone widths and find the composer, real availability and recovery path without reading configuration instructions.
4. **High · observed forms, reported save friction · One preference has several starting points.** Declare new context offered five fields and eight categories, including semantic, convention, hypothesis and procedure. Separate paths offered Add to Draft, Set Selected Assistant Subset, Save and Preview Draft, Activate Reviewed Profile and Add candidate. A first-time user cannot predict which will affect the next reply. Test a private preference for one Assistant, then a preference shared with two. Ask what to remember and who can use it. Show the resulting state in place. Keep review when sharing or activation actually changes. No completed save should require Refresh.
5. **Medium · observed · Product vocabulary gets in the way.** Skip bootstrap, Optional opaque reference, Principal ID, Collect Pinned Snapshot, Admit Approved Selection and Register Contract Fixture shift interpretation to the operator. The supplied error describes both password limits in bytes. The success notice describes internal ownership. Use ordinary task verbs, names, inline corrections and a short result. Test selecting an account and correcting a rejected input without copying an identifier or losing other entries.
6. **Medium · observed · Returning loses the task.** Back to control room opened an empty profile after departure from Conversation. Testing and administration in Daily landed there too. Restore the prior authorized page and Assistant, and route direct links to the named task. Test a deep link, Back, a different sign-in, and revoked access. Hide stale details from the previous account.

## Inventory and change targets

The independent reviewer counted **139 button roles, 45 disabled and 26 Refresh actions on 16 of 18 pages**. The last column is a proposed outcome for each page. It is not an implementation claim.

| Control room destination | Buttons | Disabled | Refresh | What should replace the current work |
|---|---:|---:|---:|---|
| Conversation | 33 | 15 | 7 | Put the message field first. Open device tuning, incident details and alert setup on demand. |
| Assistant profile | 5 | 1 | 0 | Enter identity before creating a durable record. Show Save and use, with draft and rollback as alternatives. |
| Saved voice | 6 | 2 | 2 | Show current voice, sample and choose. Update processing status while visible. |
| People & context | 8 | 2 | 1 | Name this My profile. Ask for a preference and who can use it. |
| Relationship setup | 3 | 0 | 1 | Resume existing setup automatically. Offer a clear optional review. |
| Import & review | 10 | 8 | 1 | Start with file choice. Show relevant decisions after inspection. Keep consent for import. |
| Records | 2 | 0 | 1 | Search and edit facts in place. Show Pending review or In use after saving. |
| Settings & replies | 4 | 0 | 0 | Show effective settings. Keep draft versioning behind one reviewed change. |
| Initiative & attention | 3 | 1 | 1 | Show when the Assistant may speak first. Separate session quiet from durable schedules. |
| Understanding & discovery | 13 | 2 | 2 | Separate source permission from results. Load current jobs and show next action. |
| Insights & feedback | 8 | 1 | 1 | Lead with insights awaiting a decision. Open evidence on demand. |
| Relationship Lab | 8 | 6 | 1 | Move experiments to Advanced and show prerequisites before experiment controls. |
| Readiness | 6 | 0 | 1 | Put technical checks in Advanced. Report what is missing and how to fix it. |
| Privacy & recovery | 3 | 1 | 1 | Lead with what will change. Keep exact previews for deletion, restore and export. |
| Session disclosure | 16 | 6 | 3 | Separate conversation privacy from device handoff and technical JSON. |
| Account & access | 6 | 0 | 1 | Show signed-in identity, account security and a direct Users link. |
| Assistant memory | 3 | 0 | 1 | Present suggestions separately from accepted facts. Update after each decision. |
| Persona proposals | 2 | 0 | 1 | Show pending changes first with the reason and effect of approval. |

| Permissions destination | Observed obstacle | Acceptance check |
|---|---|---|
| Capabilities & actions | The default page starts an action preparation workflow, even when entering from Accounts. | An owner can reach requests and see what needs approval. Approval and execution remain distinct. |
| People & access | A blank account list, provision button, technical ID field and separate permission action. | A new user is visible immediately by name with a starting Assistant and a readable access level. |
| Skills | Skill draft JSON is the entry point. | List existing skills first. Make editing raw definitions an expert option. |
| Proposed changes | Proposal ID is required to load a proposal. | List pending proposals by author, target and change. Preserve approval of the exact reviewed version. |

## What to keep and how to check it

Keep the visible keyboard focus outline, current-page highlight and the separation of granting permission from executing an action. Reserve confirmation for consequential changes such as broader access, deleting data, sending something externally or enabling capture. For routine edits, show the effect, save once and update the affected view. Preserve unfinished work on recoverable failures and clear it when account ownership changes.

Repeat the journeys with keyboard only, 200% zoom and a narrow viewport. Include a rejected password, duplicate account, expired administrator session, changed Assistant, shared audience during an edit and a full preference review. Measure required user decisions, errors and task completion separately from the number of visible buttons.

## Reading a reply and checking speech

Daily keeps the reader's place while a new reply arrives. A down arrow appears above the composer only after the reader scrolls up far enough to lose sight of the latest message. Scrolling back or choosing the arrow resumes following replies. Saved and live replies share a layout, with the time separate from the speaker.

The Assistant preview expands over the tools below it. In a private session, Voice Debug shows each accepted VoxCPM2 segment for the latest voice reply, Read aloud request or voice preview. Check the text and delivery fields against the outgoing request, including spoken substitutions and omitted formatting. Text chat by itself sends no speech. Reference audio and internal identifiers stay out of the panel. The display is temporary and clears when the page is hidden, the user switches chats or the session loses private access.
