# Changelog

All notable changes to Patchwork. Versions follow semver, and each section is the source for that tag's GitHub release body.

## [1.22.0] - 2026-12-30

Boards sync in the background like tasks, the Android navbar lights up where you touch it, and predictive back previews returning to the main pages.

### Added

- Deck and Jira boards start loading at launch and refresh when you return to the app, before you open the Boards tab.
- A board skeleton shows while the first load runs, and a thin progress bar shows during later refreshes.
- Android predictive back previews going back to the Tasks home tab from another main tab. When the screen underneath has no picture, the preview uses the theme background.
- The floating navbar glow follows your finger across tabs, sits over the selected pill, and starts a ripple where you touch. It also follows mouse and stylus hover.

### Changed

- Every floating + button takes the shape and size picked under Appearance, Calendar included.
- The assistant chat rises with its message box and stays put when the keyboard closes.

### Fixed

- Picking an item from a + menu clears the menu before the next page opens, so it no longer flashes in the back preview.
- The assistant welcome page waits for the message box to be measured, so its text and suggestions no longer land out of place on some fresh starts.

## [1.21.0] - 2026-12-26

### Added

- Ask "historically?" after a question about your board or to-dos. The assistant checks past work and uses the previous question for context.
- The Deck assistant can look up archived cards, cards still in the trash, and recent board and card activity when Nextcloud makes them available.
- The Jira assistant can look beyond the current sprint for completed issues and show who changed an issue's status or assignee.
- The Tasks assistant can search completed to-dos, items still in the recycle bin, and closed GitHub issues in your selected repositories.

### Fixed

- Editing a completed to-do no longer makes it look like you finished it on the day you edited it. When the completion date is missing, the assistant labels the last edit date.

## [1.20.1] - 2026-12-26

### Changed

- Syncing downloads only the lists that changed since the last time, on servers that say so. Pull down to download everything again.
- Editing, ticking or reordering a to-do sends fewer requests, so reordering a long list finishes sooner.
- Long lists show their first rows before the rest are ready.
- Completed shows 50 to-dos at a time, with a button for more.
- The Tasks, New to-do, to-do, New issue and Calendar screens and the floating tab bar do less work each time something changes.
- The offline copy is saved one list at a time, and only when that list changed. Very large accounts no longer risk outgrowing what Android can read back.
- On Android, a widget is skipped when it would draw the same thing again.

### Fixed

- On Android, to-dos at the top of a long list could stay invisible after the list loaded or synced, leaving a gap.

## [1.20.0] - 2026-12-26

### Added

- Assistants keep working when you leave the chat. Go back, switch tabs or leave the app: the to-do, Jira and Deck assistants carry on, and several can run at once. A pill beside the + button shows what one is doing and what it came back with. Tap it to return.
- On Android, a notification shows the assistant's progress while Patchwork is closed. On both platforms, another tells you when it's done. iOS gives a closed app about 30 seconds, and a request it cuts off is sent again when you come back.
- Assistant history. Every request, reply, look-up and change is kept on this device, with whether it was applied. Open it from the clock button in any assistant, or Settings > AI import. Removing a Jira account deletes the history for its boards.
- Stop a request while the assistant is thinking. Your words go back in the message bar.
- A failed voice request or spoken brain dump can be sent again without recording it again.

### Changed

- Brain dumps keep sorting after you close the sheet, and the to-dos they find wait on that day's page until you add them.
- Typing in a long brain dump history no longer rewrites every saved day on each keystroke.
- The Tasks list redraws less, boards scroll with less work, and widgets update only when their data changes.
- The app is about 2.9 MB smaller before compression, and loads the AI libraries when you first use them instead of at launch.

### Fixed

- On Android, sorting a brain dump opens the review in front of the sheet instead of behind it.
- Fixing a typo in a sorted brain dump no longer sorts the whole page again and duplicates its to-dos.
- To-dos found in a brain dump are no longer lost if you leave the review.

## [1.19.1] - 2026-12-23

### Added

- Nextcloud Deck boards get their own assistant. Ask it to add, edit, move or delete cards, or to add and rename stacks. As with Jira, nothing changes until you tap Apply.
- The assistants can look things up before they answer. The to-do assistant searches your to-dos by text, date, list or tag, and checks your calendar, free time and GitHub issues. The board assistants search issues and cards. You see each look-up as it runs, and a "Looked at N things" line under the reply.
- Attach to-dos, lists, GitHub issues, issues or cards to a message. Tap + in the message bar and choose Attach, then search and tick what the assistant should read.
- The to-do assistant can set start dates and repeats, add and rename lists, and close or reopen GitHub issues.

### Changed

- Each assistant has its own custom instructions. Rules for your to-dos no longer apply on Jira or Deck boards, and the other way round.
- The assistants send a short summary of your to-dos or board and fetch the rest on demand, so a large board no longer gets cut off at 150 issues.
- Replies name to-dos, cards and issues by their titles.
- The floating + buttons are a size smaller. Regular is 56, medium 64 and large 80.
- On iOS, the + button is tinted Liquid Glass.

### Fixed

- On Android, picking a shape for the floating + button no longer leaves a rounded rectangle behind it.
- On iOS, the assistant chat no longer slides under the header.
- On iOS, dictation no longer freezes on "Getting the mic ready". If the mic doesn't start, you see an error after a few seconds.

## [1.19.0] - 2026-12-21

### Added

- Ask AI about your to-dos. Tap + on Tasks and choose Ask AI, then type, talk or send a photo: "push the dentist to Friday and tick off groceries", "clear everything I finished", "find duplicates". The assistant drafts the changes, one row per to-do, and nothing changes until you tap Apply. It can add, edit, tick off, reopen, move and delete. Deletes ask first and go to the recycle bin.
- On Android, pick the shape and size of the floating + buttons under Settings > Appearance > Floating buttons. There are 14 shapes, from the plain M3 button to cookie, clover, flower, gem and heart, in three sizes.
- The Boards list has a + button for a new board, card or issue.
- On every board, a + button holds New issue or New card and Add column. On Jira boards it also holds Ask AI and Talk to board, and holding it starts the assistant in voice mode.

### Changed

- On Tasks, the mic button and the brain dump icon fold into the one + button. Tap it for New to-do, Dictate, Brain dump or Ask AI. Hold it to start dictating.
- AI is marked with one four-point spark everywhere in the app, in place of the cluster of sparkles.
- The floating buttons have a soft shadow, squish when pressed and turn one notch as they open.

## [1.18.1] - 2026-12-18

### Fixed

- On Android 14 and later, swipe back from Look and feel to preview Settings behind it. Drag back to the edge to cancel, or release to return to Settings.

## [1.18.0] - 2026-12-15

### Added

- Send a photo to the board assistant. Tap + in the message bar and pick Photos or Camera. The assistant reads the image, and issues it creates get the photo attached in Jira.
- Custom instructions for the board assistant. Open them from the sliders button, the welcome screen or the + menu. Write your own rules or tap an idea such as "Bugs go to me", and the assistant follows them on every request, on every board.
- Tap a change in the assistant's plan to see all of it: every field a new issue gets, its full description and sub-tasks, and each issue's value before and after. Leave a change out or add it back from there.

### Changed

- The board assistant is a proper chat. The tab bar steps aside, the message bar is docked at the bottom with the mic or send button on the right, and your message shows the moment you send it.
- While you talk to the assistant, five bars follow your voice smoothly instead of the old jumpy waveform.
- After applying a plan, the issue page shows "Reviewing 1 of 5" with a progress track and previous and next buttons.
- On Android, the board top bar keeps the back button, title, assistant button and one overflow menu. New issue, Talk to board, columns and Open in Jira live in that menu.
- On Android, the issue page puts status, priority and assignee in chips under the title, lists the other details as two-line rows, and moves delete, open in Jira and save into a floating toolbar. A sub-task's parent is a row in the details list.
- On Android, the new issue sheet uses chips for where the issue goes and its details, and a button group for the issue type.

## [1.17.0] - 2026-12-15

### Added

- Jira boards have an assistant you can type or talk to. Tap the sparkle button, or on iOS choose Talk to Board, and ask for what you want: new issues and subtasks, column and sprint moves, field edits, assignees by name, closing, reparenting or deleting. Each step shows as a card you can switch off, and nothing reaches Jira until you tap Apply. Deletes ask a second time.
- After applying, the assistant can open every changed issue in turn, with previous and next buttons on the issue page.
- The Jira issue page has a subtask section with a progress bar. Tick a subtask to finish or reopen it, or add the next one inline.
- Make an issue a subtask of another from its page or from the board's Move sheet, and turn a subtask back into its own issue.
- Import Slack Lists as tasks. Connect Slack under Settings, paste each list's link, then choose Import from Slack in My lists. Imports go into a list called Slack with the Slack logo, and each task links back to its item. Slack Lists need a paid Slack plan.

### Fixed

- On Android, pressing back on the main Tasks screen closes the app every time. Before, a press could bounce back into Patchwork and do nothing.

## [1.16.0] - 2026-12-01

### Added

- On Android, a back swipe previews leaving the current screen. From the main Tasks screen, Android can preview the home screen. Back still closes an open task card or leaves selection mode first.
- Connect Tasks.org Cloud with a generated app password, or share lists with OpenTasks by connecting Patchwork to the same CalDAV server you use in DAVx⁵.
- The CalDAV service picker fills in known server addresses, including Fastmail, mailbox.org, and Posteo. Choose Other CalDAV for a server that isn't listed.

## [1.15.0] - 2026-11-29

### Added

- Swipe left or right on the day timeline to move one day at a time. Pinch to change the height of the hours. Patchwork remembers your zoom level.
- Add Week, Next up, Progress, Focus, and Quick add widgets on Android and iOS.

### Changed

- Calendar opens near the current time or the first scheduled item on the selected day. The week strip shows today and marks days that have tasks or events.
- Android widgets use your wallpaper colours and adapt when resized. iOS widgets have updated layouts for each supported size.
- Tasks opens with your last sync while CalDAV refreshes on Android and iOS. On a first sync, placeholder rows clear after 600 ms. A toast appears if the sync is still running after 2.5 seconds.
- On Android, the pull-to-refresh indicator follows the drag and shows when to release.

## [1.14.1] - 2026-11-27

### Changed

- Dark mode colours on Android are calmer. On fixed palettes like Paper, Ocean and Forest, the Today, Scheduled, All and Overdue tiles, list colours and accent backgrounds are soft tints instead of bright fills. Light mode is unchanged.

## [1.14.0] - 2026-11-27

Calendar events from the + button, a week view on tablets, and Jira fields you can actually change.

### Added

- The + on the Calendar tab opens a menu with Task and Event. Event opens your phone's calendar form on the selected day, starting at the next whole hour today or 9 am on other days.
- Create a list wherever you pick one. The list picker in Move, the new to-do form, brain dump and the recycle bin ends with a New list row. On Android, the category chips in the new to-do form have a New category chip too.
- Tablets and unfolded foldables get a week view: seven day columns with to-dos and events on the hours, and the month beside it when there's room.
- Change the assignee and reporter on a Jira issue by searching for people. Components, boards and sprints come from Jira in lists you can search, on an existing issue and when you create one.
- On Android, a back swipe while the + menu is open shrinks it toward the button. Finish the swipe to close it, or let go to keep it open.

### Changed

- Android surfaces follow Material 3's tone-based colors. Every palette gets the same ladder of backgrounds and containers from its own hue, and pure black shifts the whole ladder darker.
- On wide screens, Create task uses two columns with Create in the top bar, the card page puts the description and details side by side, and a board fits three columns on an unfolded Fold.
- iOS bottom sheets are solid instead of Liquid Glass. The GitHub issue toolbar and the AI review's Add button now use glass, like the other floating controls.
- The Jira card on Boards has an X and only shows once. The "Can't reach Jira boards", "Can't reach Deck boards" and "Jira needs a new API token" cards can be closed too, and come back on your next visit if the problem is still there.

### Fixed

- The Android loading spinner sits in the middle of the screen, not a header's height below it.
- The selected tab in the navigation rail no longer turns into a square after switching tabs.

## [1.13.0] - 2026-11-26

A new icon, shortcuts from the home screen, Siri and Gemini, and Jira issues that show everything Jira shows.

### Added

- Long-press the app icon for New to-do, Dictate, Brain dump and Search.
- On Android, pin a list or a board to the home screen. Long-press a list for Edit list, then Add to home screen, or long-press a board card.
- On iPhone, Siri and the Shortcuts app can add a to-do, start a brain dump, dictate, or open Today. Try "Add a to-do in Patchwork".
- On Android 16, Gemini can add a to-do, read today's tasks and your lists, and open the brain dump or dictation. A to-do added through Gemini is saved the next time Patchwork opens.
- Move a Jira issue to another sprint or the backlog from the Sprint row, the Move button, or by long-pressing its card on a board.
- Jira descriptions show images, tables, panels, mentions, status lozenges and code blocks. Tap an image to see it full screen.

### Changed

- A new icon: a stitched patch with a check. iOS has dark and tinted versions, and Android's themed icon follows your wallpaper.
- Dictating a to-do uses the brain dump recorder: a clock, a live waveform, pause, and the screen stays awake while you talk.
- Android menus and dialogs follow your theme, including pure black, with rounded corners and a check next to the selected item.
- Jira descriptions with images or tables can be edited in Patchwork. Images, tables and mentions are kept exactly as they were.

### Fixed

- The Android icon no longer covers the patchwork with a white square, and the themed icon is no longer a solid tile.
- Bold text in some Jira descriptions no longer shows stray asterisks.

## [1.12.0] - 2026-11-26

Calendar has its own tab. Tap the floating plus to add a task on the selected day.

### Changed

- The calendar leaves more room for the timeline, and opening a task from Calendar keeps you in that tab.
- CalDAV account setup uses one service picker. iCloud fills in its server address, and switching back restores the URL you entered.

### Fixed

- Deleting an on-device task moves its checklist to Recently Deleted with it. Restoring the task brings back the checklist and its completion state.
- If a CalDAV list fails to refresh, Patchwork keeps its last known tasks and reminders.
- Retrying a queued Nextcloud attachment does not upload a duplicate, and date-only tasks stay on the correct day in widgets.

## [1.11.0] - 2026-11-25

Patchwork can show your calendar events alongside your tasks. On iPhone, you can also manage your Apple Reminders lists in Patchwork.

### Added

- Turn on Show calendar events in Settings → Calendars and reminders. Events from selected calendars on your phone appear in the day view, including all-day events. Tap an event to open it in your calendar app.
- On iPhone, turn on Apple Reminders in the same settings page to see your Reminders lists in Tasks. Adding, editing or completing a reminder in Patchwork saves the change back to Apple Reminders.

### Fixed

- CalDAV account setup can discover to-do lists on servers that use different paths from Nextcloud.

## [1.10.0] - 2026-11-25

Meet Patch. A first-run intro, an About page, and one toolbar style everywhere.

### Added

- Patch, the quilted mascot from the icon, in eleven moods. Patch shows up in empty states, the app lock, AI progress, the brain dump, the focus timer, search, the 404 and crash screens, and pops up through the confetti when a list is done. Tap Patch for a squish.
- A first-run intro: a welcome, a short tour, the look (theme, colors, pure black), then where your tasks live. Existing installs skip it. Settings, About has Show the intro again.
- An About page with where your data goes, help, source code, the changelog and third-party notices.

### Changed

- Every floating to-do toolbar uses the to-do page's style: a dark pill with round buttons and the main action on the right. It stays dark on AMOLED black. iOS 26 keeps Liquid Glass.
- On Android, Switch board and Move to are a stack of tonal cards like My lists.

## [1.9.2] - 2026-11-24

Offline gets out of the way, the calendar keeps its header in place, and Android boards stack like your lists.

### Added

- The offline banner on Tasks has a close button. An Offline chip next to the task count stays, and tapping it brings the banner back.
- Patchwork checks the connection in the background while offline. Once it's back, it sends saved changes and refreshes every list without a tap.

### Changed

- The Android calendar keeps the day, month and week fixed, and only the hours scroll. The timeline covers the whole day and opens with the now line in view. Tapping a day no longer scrolls the header away.
- Android Boards shows boards as a stack of cards like My lists, with starred and recently opened boards first. The Starred, Recent, Jira and Deck tiles are gone.
- Labels, section headers and chips no longer use all caps.
- Android loading screens show the morphing shapes without the circle behind them.

## [1.9.1] - 2026-11-24

Brain dumps keep their raw text, sync problems read in plain words, and the navbar takes Paisa's options.

### Added

- Sorting a brain dump also saves the text word for word as a dated to-do in a Brain dump list, created the first time you sort.
- Sorting shows its steps while it works: a Material 3 card on Android, and a glass button with status capsules and an Apple Intelligence glow on iOS.
- Voice brain dumps have a live waveform, a large timer, and pause and resume. The screen stays on while you talk.
- Appearance has Paisa's navbar options: floating navbar, tab titles, frosted glass, and which tabs show. Boards and Search can be turned off and open from Settings instead.
- My lists starts with All tasks, shows followed GitHub repos, and has New list. Long-press a list to edit it.
- The Android Boards home has the same tiles as Tasks, for Starred, Recent, Jira and Deck.

### Changed

- Offline, failed syncs and changes waiting to upload share one banner on Tasks. Boards uses the same banner, and errors say what went wrong in plain words, with the raw text behind Details.
- The Tasks title opens My lists on Android. On iOS it is a native pull-down menu of your lists.
- A board's search, filter and sprint chips share one row, so columns start higher. Cards are shorter, with the assignee next to the issue key.
- The voice sheet no longer dims the screen behind it.

## [1.9.0] - 2026-11-24

Patchwork adds Nextcloud task attachments, a daily planner, and on-device AI on supported phones.

### Added

- Attach photos, camera captures, or documents to Nextcloud tasks in the mobile app. Preview images and open or share files from task details.
- Files picked offline stay on the device across restarts and upload when sync resumes. You can discard a waiting file before it uploads.
- Plan your day on a calendar timeline, give tasks start and end times, and run a focus timer or stopwatch on any to-do.
- Pin tasks, set repeats, edit lists as text, and turn a typed or dictated brain dump into to-dos.
- Use on-device AI for supported text features on compatible iPhones and Android devices.
- Back up and restore tasks, share lists by QR code, lock the app, and add a home screen widget for your last opened board.

### Changed

- Android has redesigned task and Deck card pages, a full-page task composer, and updated calendar, board, and timer controls.
- Search includes Jira issues and boards. Deck boards have search, quick filters, and expandable checklists on cards.

### Fixed

- Task and board inputs stay above the keyboard, and Back from a Deck card returns to Boards.
- CalDAV writes fold long calendar lines at 75 bytes. Moving tasks between Nextcloud accounts copies their files, while moves to local lists or other providers keep links to the originals.

## [1.8.3] - 2026-11-16

Motion for the Android floating navbar, section counts that roll, and empty states that ease in.

### Added

- The floating navbar's selection pill slides between tabs instead of switching on and off. Its leading edge moves faster, so it stretches a little on the way.
- The floating navbar gives under your finger and leans toward it, then springs back. A soft light follows the touch. The round search and back buttons do the same.
- Each tab's icon makes a small move when you tap it. Tasks hops, Boards wiggles, and the Settings cog turns.
- The count in a task section header rolls up or down when it changes.
- Empty states on Android fade in with a small rise.

### Changed

- On light themes the floating navbar's shadow takes the accent colour.
- Animations follow the system's reduce-motion setting.

The navbar and press motion is adapted from [Expressive Clock](https://github.com/samuelbeckman/expressive-clock) by Sam Beckman, built on Material Clock by Rayane Bouafia, under the MIT licence.

## [1.8.2] - 2026-11-08

A patch for subtasks hidden under completed parents, drags inside Android sheets, sheet input padding, and button colours.

### Fixed

- Open subtasks of a completed parent move to the top level instead of riding into the collapsed Completed section. They count as open again, and opening one from a notification opens the subtask.
- Drag-to-reorder inside an Android sheet receives touches. The sheet content mounts its own gesture root because Compose draws the sheet in a separate window.
- Column, list, and board name fields keep their horizontal padding on Android.
- Disabled buttons use the M3 neutral container and text colours instead of a faded accent fill, which was hard to read on dark sheets. Loading buttons keep their variant colours.
- Android sheets sit one step lower than their fields, so inputs and rows stand out, and the new-task destination dock matches.

## [1.8.1] - 2026-11-08

Two fixes for Android: a new wallpaper palette now applies without restarting Patchwork, and the Reorder Columns sheet lets its rows be dragged.

### Fixed

- Android applies a new Material You wallpaper palette as soon as it changes. The app used to keep the old system colours until it was killed, because MainActivity handled the palette change itself.
- Reorder Columns on Android drags the column you hold instead of pulling the sheet down. Back, outside taps, and the close button still dismiss the sheet.

## [1.8.0] - 2026-11-07

Patchwork 1.8 keeps working without a connection. Lists and to-dos can live on the device, account data is cached, new items wait in an outbox, and dictation says what is wrong before it records.

### Added

- On-device lists and to-dos, stored only on the phone. Create one from the list form, and move to-dos between device and account lists without breaking subtasks.
- Cached lists and tasks for each CalDAV account, so the app shows the last known content when the network is down.
- A sync outbox for to-dos, GitHub issues, and Jira issues created without a connection. Waiting items show a badge in the task list and a banner with Sync now.
- An Offline & Sync settings screen with on-device lists, every waiting item, per-item errors, Sync now, and discard.
- Account chips in the create-list form, including On this device.

### Changed

- The outbox sends at launch, when the app returns to the foreground, and every 30 seconds while something is waiting.
- Dictation checks for an audio-capable model and a usable connection as the sheet opens. Missing models offer a link to AI settings; offline and weak connections get their own message.
- Audio models that cannot hear voice notes are skipped, and each audio attempt times out after 90 seconds instead of stalling the ladder.
- CalDAV requests time out after 30 seconds, and a dropped connection is retried rather than failing the query.

### Fixed

- Offline-created to-dos keep a fixed iCalendar UID, so a retried upload that already landed is recognised instead of duplicated.
- Completed to-dos serialize as completed when they are created through the outbox.

## [1.7.1] - 2026-11-07

Patchwork 1.7.1 adds column reordering, an optional Boards tab, floating actions on Deck cards and Jira issues, and Markdown notes in board editors.

### Added

- Reorder Deck columns from a drag sheet. Hold a column, drag it to a new place, and save; each moved column gets its new position.
- Open the Reorder Columns sheet from the board toolbar or from Edit Column.
- Delete a Jira issue from the issue screen, with a confirmation. Jira still refuses issues that have subtasks.
- A Boards tab toggle in Appearance. It is on by default.

### Changed

- Deck cards and Jira issues use the same floating Move and Delete bar as tasks.
- Board card descriptions and Jira descriptions render as Markdown and switch to the editor on tap, matching task notes.
- With the Boards tab off, Deck disappears from the native tabs, floating bar, and navigation rail, search stops indexing Deck cards, tasks hide Move to Deck, and Jira settings says the tab is off.

### Fixed

- Deck and issue editors leave room for the floating action bar instead of ending behind it.

## [1.7.0] - 2026-11-07

Patchwork 1.7 makes Jira boards draggable, groups their cards by sprint, and fixes keyboard positioning for settings fields and the floating task bar.

### Added

- Drag cards on a Jira or Deck board. Long-press lifts the card, dragging reorders it within a column or moves it to another column, edge zones auto-scroll the board and the column, and a drop line marks the landing slot.
- Long-press without moving still opens the Move to sheet.
- An All view on Jira boards, with cards grouped by sprint and dashed dividers between groups.
- Sprint filtering. Pick any combination of sprints and the backlog from the filter sheet.
- Jira rank updates when a card moves, so the new order survives a refresh.
- The issue screen shows its sprint even when the issue was opened from search or a link, not just from a board.

### Changed

- New issues created from the All view land in the active sprint.
- Done Jira issues keep the last finished sprint they belonged to instead of falling into the backlog.
- Android settings scroll the focused field above the keyboard after it appears.
- The floating task action bar tracks the keyboard on both platforms and accounts for the Android navigation bar.

### Fixed

- The settings keyboard no longer leaves focused fields hidden below the keys on edge-to-edge Android.
- The task action bar no longer sits behind the keyboard on Android.
- Sprint views resolve back to All when a saved sprint has closed or the board stops reporting sprints.

## [1.6.0] - 2026-11-06

Patchwork 1.6 adds multiple GitHub and Jira logins, a full Jira issue workflow with sprint planning, RelayRoom as an AI gateway, and several default reminders per task.

### Added

- Connect more than one GitHub token or Jira login. Issues, repositories, boards, and token failures stay attributed to the account that owns them.
- Jira sprint and backlog views, with a sprint bar, active and upcoming sprints, and a saved view for each board.
- A Jira issue editor for summary, Markdown description, labels, priority, due date, assignee, status, and sprint. Descriptions convert between Jira's ADF and Markdown, and unsupported ADF blocks keep the description read-only instead of dropping them.
- A New Issue sheet that creates an issue in the chosen board, column, and sprint, with assign-to-me, issue type, priority, and labels.
- RelayRoom as a built-in AI provider: save a gateway key and URL, load live aliases and routed models, and choose Auto, Subscription, or API-key routing per model.
- Gateway-reported reasoning levels and capabilities for RelayRoom models, with feature tags on drafts, refinement, photo imports, and dictation.
- Up to five default reminders per task, from at the due time to one week before. Each due task gets one notification per reminder.
- Native iOS search, menus, large titles, and glass toolbars on the Boards and issue screens.

### Changed

- Deck cards use the same title, Markdown notes, detail rows, and primary action pieces as Jira issues.
- iOS 26 uses transparent Liquid Glass stack headers and the system tab bar, with filled symbols for the selected tab.
- iOS empty states use SwiftUI's ContentUnavailableView with native glass buttons.
- Bottom sheets on edge-to-edge Android size themselves to the physical screen and use the Material 3 emphasized slide.
- Existing single-account GitHub and Jira credentials migrate on first read. The old reminder lead time migrates into a one-item reminder list.

### Fixed

- GitHub repositories visible to several accounts are listed once, under an account that can write to them.
- A revoked GitHub or Jira token expires only the account that used it.
- RelayRoom requests no longer depend on a local client checkout, so release builds are self-contained.
- Jira board tiles load project avatars with the right login's auth headers.
- The iOS floating action buttons clear the native tab bar.

### Removed

- The old Deck card form and its previous/next column buttons.

## [1.5.0] - 2026-11-05

Patchwork 1.5 turns Boards into one place for Nextcloud Deck and Jira, adds voice dictation, renders task notes as Markdown, and uses the extra room on tablets and foldables.

### Added

- Unified Boards list for Deck and Jira, with starred and recently opened boards, search, and a board switcher.
- Jira Cloud connection with an Atlassian API token. Browse boards and active sprints, move issues through status transitions, create issues in a column, and show issues assigned to you, reported by you, or either.
- Horizontal board view for both sources, with inline card creation, long-press moves, filters for type, priority, and label, and links to open a Jira issue or board in the browser.
- Voice dictation from the Tasks FAB or the add dialog. Record a note, let an audio-capable model transcribe it, and review the staged to-dos before saving.
- Rendered Markdown notes with headings, lists, quotes, tables, code, images, links, and GFM task boxes. Tap notes to edit and tick checkboxes from the rendered view.
- Model-specific thinking levels from models.dev, including Off, Minimal, Low, Medium, High, Extra High, and Max where a provider supports them.
- A Material 3 navigation rail on wide Android windows, the iPad sidebar, and two-pane Tasks and Settings layouts on tablets and unfolded foldables.
- A Navbar labels option for Android's Material bottom navigation.

### Changed

- Task detail is shared by the pushed screen and the split-view pane. Folding the device moves an open to-do into a full screen.
- Lists, search results, and board columns stay at a readable width and meet at the hinge on foldables.
- Provider rows use real brand marks instead of generic glyphs.
- iOS switches to system empty states, SF Symbols, a Liquid Glass FAB, native sheet titles, Things-style rows, and keyboard-aware action bars.
- Loading states show one spinner by default instead of stacking a linear track.
- `expo-audio` handles recording, `marked` handles Markdown, and a local `patchwork-window` module reads fold posture and hinge bounds.

### Fixed

- Jira boards refresh and mark the connection expired when a token is revoked.
- The floating tab bar gets out of the way while typing, except when it holds the search field.
- Android bottom sheets pin to the physical screen on edge-to-edge devices.
- Tasks opened without stack history get a back button to their tab root.
- Voice recordings that are silent, empty, or longer than 15 MB are rejected before a model call.

### Removed

- The old single-board kanban components and per-platform Deck cards.

## [1.4.0] - 2026-11-05

Patchwork 1.4 is the Things-style redesign. Tasks, search, settings, GitHub issues, and AI import now share one to-do language, and home screen widgets arrive on Android.

### Added

- Inline task cards on the Tasks screen: edit the title, live Markdown notes, list, tags, due date, priority, and checklist without opening another page.
- Today, Upcoming, Anytime, and Someday buckets, a list switcher sheet, and tag filter tabs.
- Android home screen widgets for Today, Upcoming, and List, built with `expo-widgets` and the wallpaper Material You palette.
- A full-screen AI review editor for drafts and OCR imports, with list, tags, date, priority, and checklist fields editable before creating.
- A thinking budget for reasoning models (Auto, Low, Medium, High), mapped to Gemini `thinkingLevel` and OpenAI `reasoningEffort`.
- Labels when creating GitHub issues, plus an issue detail page with inline body editing.
- Scoped task and issue results in Search, with filter chips and in-place task opening.

### Changed

- Settings rebuilt on shared inset-grouped iOS and Material 3 Expressive layouts, covering accounts, appearance, notifications, AI providers, and repositories.
- Task detail and the add dialog rebuilt around a breadcrumb, live Markdown notes, a checklist, and one details group for date, priority, list, and Deck.
- Android floating navbar restyled after Google Photos. Every tab is labeled, the active tab gets a tonal pill and icon, and the capsule is 64dp.
- iOS widgets restyled after Things 3 with Liquid Glass backgrounds, an add button, overdue emphasis, and day groups in Upcoming.
- App upgraded to Expo SDK 58 (React Native 0.88, React 19.3).
- AI prompts now receive local time, UTC offset, and weekday so relative dates resolve in the device's zone.
- GitHub issues and tasks share the same checkbox, row, and section components.

### Fixed

- Material You palettes with 8-digit hex values no longer break tinted backgrounds, and off-tone containers are rebuilt from the accent color.
- The splash overlay covers the window during the native splash handoff, and the native splash waits for the overlay to lay out.
- Stacked screens no longer crash from hooks running inside the navigator's `SceneView` when a screen gains the themed header options after mount.
- Android loading states use a single Material 3 indicator instead of a bubble inside a ring.
- The FAB clears the iOS tab bar and is reachable by screen readers on Android.
- Widget helpers survive `expo-widgets` serialization, and Live Activities no longer load on Android.
- Xcode 27 accepts the app icon fill format.

### Breaking changes

- GitHub now connects with a fine-grained personal access token only. Credentials from the old GitHub App sign-in are reported as expired, so paste a token in Settings to reconnect.
- The AI tab is gone. Drafts and photo imports open from the add dialog and review at the root `ai-review` screen.

### Removed

- GitHub App device flow, token refresh, and OAuth availability checks.
- The separate new GitHub issue screen, issue create form, and repository picker.
- The old task list menu and create destination control.
- `react-native-android-widget` in favor of `expo-widgets`.

## [1.3.0] - 2026-09-09

- Rename and delete task lists from the in-app list menu, with confirmation before deleting a list's tasks.
- Redesigned light and dark splash screens, with an in-app animation that continues the native splash and no blank frame between them.
- Startup gives up on saved settings after four seconds and starts on defaults instead of sitting on the splash.
- Native and web API modules are split behind Metro extensions so a missing symbol fails the build instead of appearing as `undefined`.
- Fixed the web health check path and a web color-scheme crash.

## [1.2.0] - 2026-07-27

- Create GitHub issues from the app, with a repository picker, permission-aware create, and assign-to-me support.
- Switch between Task and GitHub issue while drafting, keeping the typed title and body across the swap.
- Tag picker moved to a root sheet so it stays reachable over the create sheet.
- Hardened CalDAV VTODO parsing for multi-value tags, triggers, and timezones.
- Task form priority snapped to the UI buckets and calendar permission requested lazily.

## [1.1.0] - 2026-07-26

- GitHub issues rebuilt with on-device auth, paginated multi-repo sync, rate-limit and partial-sync warnings, and issue close/reopen.
- AI provider settings with a shared model catalog, per-provider screens, and custom OpenAI-compatible endpoints.
- Shared design system for buttons, empty states, loading, sheets, and glass surfaces.
- Material 3 palettes, high contrast, motion tokens, and a master haptics switch.
- Floating pill tab bar on Android and scroll-minimized tab chrome.

## [1.0.0] - 2026-07-25

- First production Android APK, built with EAS and published to GitHub Releases and F-Droid.
