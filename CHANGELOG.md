# What’s new

What changes for people who use or operate Canevif. Versions follow [semantic versioning](https://semver.org/).

## 1.0.12 · 1 January 2027

**In short**

- **English wherever only one language is possible**: installation scripts, server logs, administration commands, the board-reading connector for AI tools, documentation. The app itself stays in English and in French.
- **A browser set to neither French nor English now opens Canevif in English**, no longer in French. A browser set to French keeps French, and the language someone chose is kept.

**Good to know before updating**: the database does not change. To keep French for browsers set to another language, set `CANEVIF_DEFAULT_LANGUAGE=fr`.

### New

- **English names for the script options**: `-Update`, `-Rollback`, `-MultiplePods`… The French names still work, and so do the former answers (`OUI`, `EFFACER`). [Old and new text of each message](docs/engineering/langues-messages.md).
- **A program that calls the API** without giving its language gets its refusals in English. With `Accept-Language: fr`, it gets them in French.
- **Waiting page and offline page** in English, with French below.
- **If the English texts cannot be downloaded**, the page asks for them again. If that fails too, it opens in French and says why in English.
- **Documentation in English**, with the presentation, the user guide and the installation guide in French too.

## 1.0.11 · 31 December 2026

**In short**

- **Move from Mural, without an administrator**: export your board as PDF, drop it into Canevif, and get editable objects back.
- **118 templates instead of 28**, in French and in English: meetings, retrospectives, ideas, strategy, projects, product, users, decisions, processes, teams, training and diagrams.

**Good to know before updating**: the database does not change.

### New

- **“Move from Mural”**, on the home page: three steps, a preview before creating, then a report of what is editable, simplified or missing. Sticky notes, shapes, texts, arrows, drawings and areas become objects again; the rest keeps its place as an image. Ten files at most at a time. Tried on a single real Mural export, with no image, arrow or rotated object: compare the result with the original.
- **Your Mural file is read in your browser**: only the resulting board is saved in Canevif.
- **90 more templates**, ready to fill in: team garden, decision matrix, user story map, pre-mortem, org chart, flowchart, training session… Everything in them can be edited.
- **Duration and number of people** on each template and under its thumbnail.
- **Three more categories**: Product, Team organization, Diagrams. “Problem solving” is now called “Improvement and processes”. Each category says how many templates it contains.
- **Template search**: those whose name matches come first, whether you type it in French or in English.

### Fixed

- **Letters typed while the window for a returned text opens**: they are no longer lost. The window lets you finish, or adds them to what it shows.
- **Browsing quickly through all the templates** no longer reaches the limit on reads per minute.
- **Templates, with a slightly wide font**: the end of some texts is no longer lost on screen or in exports.

## 1.0.10 · 31 December 2026

**In short**

- **Installation and update on Windows**: an antivirus that is still examining the files no longer stops them.

**Good to know before updating**: the database does not change, and neither does Canevif itself.

### Fixed

- **« Decompression ratee… Access to the path… is denied »** (“Unpacking failed…”), with the line to paste: Windows refused to rename a folder while one of its files was still held, and the installation stopped. It now waits 20 seconds at most, then finishes another way. An incomplete folder is still never used. `-MettreAJour` does the same.
- **Copy of the installation’s data and settings**, on Windows: same wait before giving up.
- **Accurate message**: a denied access is no longer reported as a lack of space. The message says what to do, and the antivirus stays on.
- **Leftovers from an interrupted attempt**: the line to paste deletes the temporary folders from previous times.

## 1.0.9 · 30 December 2026

**In short**

- **“Editable PowerPoint”** keeps mind maps, groups, drawings and rotated objects.
- **Offline**: a stretched area takes in its objects when the connection returns, and an archive keeps the outline’s hidden steps.

**Good to know before updating**: the database does not change.

### New

- **“Editable PowerPoint”** accepts mind maps with their connections, groups, drawings, sticky notes with drawings, rounded rectangles and rotated objects. A column’s dashed outline stays dashed.
- **Classification**: when a more sensitive level allows what a less sensitive level forbids, the catalog page points it out. So does the AI setting.

### Fixed

- **Area stretched during an outage**: when “Live” returns, it takes the objects it covers and gives back the others.
- **JSON archive made without a connection**: it keeps the outline’s hidden steps.
- **AI assistant on a phone**: a correction made after reopening a suggestion is kept, even if you close with the cross.
- **Browser storage blocked**: a message says why the board stays read-only.
- **Private mode**: strengthened checks ([what 1.0.8 allowed](docs/security/corrigees.md#fixed-by-109)).
- **Text deleted then restored**: if it was imported too short for its content, it keeps its height instead of coming back enlarged.

### Documentation

- **[Fixed weaknesses, in plain words](docs/security/corrigees.md)**: what 1.0.7 allowed.

## 1.0.8 · 30 December 2026

**In short**

- **Gestures closer to the ones you know**: right-click, text, tags, planner, tooltips.
- **“Editable PowerPoint”** keeps images, icons, lines and connectors.
- **Texts and undo**: a label typed during an outage comes back to its author; clearing a sticky note can always be undone.

**Good to know before updating**: the database does not change.

### New

- **Images, icons and connectors in “Editable PowerPoint”**: an image stays an image, with its caption; a straight or elbow connector stays attached to its objects. A curve keeps its drawing. A mind map, a group or a sticky note with a drawing still causes the export to be refused.
- **Place an object with the keyboard**: the chosen tool, for example an area, a shape or a table, is placed with `Enter` in the middle of the view.
- **“Title and columns”**, in a planner’s toolbar: the panel with all its names.

### Changed

- **Planner**: placing it no longer opens any panel.
- **Text tool (`T`)**: it places a paragraph at the same size as the panel and as `Ctrl` + `Alt` + `T`. Before, the text was half the size.
- **Text panel with the keyboard**: `T` then `Enter` places a paragraph, like a click. The title is one arrow key away.
- **Tag on a sticky note**: on its own, it takes the width of its name instead of the whole note, in exports too.
- **Right-click**: no row is outlined in advance any more. With the keyboard, nothing changes.
- **Duplicate (`Ctrl` + `D`)**: the copy no longer lands on a neighboring object. It goes a little further to the right, or below.
- **Pasted text**: it has the size of a paragraph from the panel. Texts already placed do not change.
- **Voting session**: the invitation says who is starting it, when you already see that person among those present.
- **Connection point**: a click creates the next object and places the cursor in it right away.

### Fixed

- **“Properties” panel**: it no longer covers the selected object. The view slides just as far as needed, and returns when the panel closes.
- **Paragraph added from the panel**: it is no longer written over the neighboring title.
- **Tooltips**: shown in full under the top bar; in a narrow window, they no longer cover the neighboring tools.
- **Empty board opened by several people**: someone’s first sticky note no longer moves the others’ view when they can already see it.
- **Present**: a message shown just before no longer stays on the first step.
- **Line or connector added with the keyboard**: it no longer sticks to the previous line.
- **“Clear content” on a sticky note**: clearing, changing a style, then undoing both does bring the text back. Before, the second undo was refused.
- **Private mode**: strengthened checks ([what 1.0.7 allowed](docs/security/corrigees.md#fixed-by-108)).
- **Linking your organization identity**: when it is refused, the page finally says why, and whom to ask for authorization or reactivation.
- **Changing accounts during administration**: the home page always opens on “Home”.
- **Screen reader**: the description requested right after a move is no longer replaced by the move.
- **Templates**: strengthened checks ([what 1.0.7 allowed](docs/security/corrigees.md#fixed-by-108)); a workspace’s administration can remove a suspended template, without seeing what it contains.
- **Label of a mind map connection**: typed when the network connection drops, it comes back to its author instead of being lost.

### Documentation

- **[Fixed weaknesses, in plain words](docs/security/corrigees.md)**: what versions 1.0.5 and 1.0.6 allowed, who could take advantage of it, and what to check on your side.

## 1.0.7 · 30 December 2026

**In short**

- **Two people writing in the same text or the same cell**: the two texts are merged, and each keeps its style.
- **Copy up to 600 objects**, even with a grid, a table or formatted words, with a single undo.
- **“Editable PowerPoint”**: tables become real tables.
- **A workspace’s log**: a restriction lifted on a board has its own row, with the before and the after.

**Good to know before updating**: the database does not change, and since 1.0.4 nobody has to sign in again. Rolling back to 1.0.6 remains possible.

### New

- **Tables in “Editable PowerPoint”**: a table becomes a real PowerPoint table, with its colors, merged cells, formatted words and links. Hidden rows and columns are not in it. An image, an icon or a connector in the area still causes the export to be refused.
- **“Actions” window**: “dynamic table”, “planner” and “emoji” are in it, and many other everyday words lead there: drawing, poll, print, calendar, background, “follow me”.
- **Copy up to 600 objects with a grid, a table or formatting**: duplicate or paste, with a single undo. Beyond 200 objects, the copy can include up to 60 areas, tables, cards, images and other special objects. Cutting keeps its limits.
- **A workspace’s log: “Restriction lifted on a board”**, with the level before and the level after. If the board then leaves the workspace, the row for its departure repeats it, with the date and the person. On a board you cannot open, a level set by automatic analysis is not named.
- **“Group” on right-click**: offered for up to 600 objects, like the shortcut.
- **Move a board to another workspace**: if your workspace retains it, the window says so from the start, without waiting for the confirmation.
- **A workspace’s log, member rules**: each changed rule has its row, with its direction: invitations by editors, room creation.

### Changed

- **Undo a copy of several objects**: if someone has changed one of them since, it stays with whatever depends on it, and the others go. Before, the whole step was lost.
- **CSV file of the log**: a last column, `board_withheld`, marks the rows whose board is withheld from you, as on screen. With classification details, three columns say what was lifted, when and by whom.

### Fixed

- **Two people writing in a formatted text**: the two texts are merged, with their styles, as for plain text. If you both rewrite the same word, yours stays displayed, ready to copy.
- **Two people writing in the same cell**: the two additions are merged. A date, a number or a choice is never mixed.
- **Copy of a table, deleted then restored**: the duplication can still be undone.
- **Dynamic table that asks “What do you want to track here?”**: a double-click followed by typing no longer changes tools.
- **Session ended while writing in a cell**: the text was lost. It now waits on the sign-in screen.
- **Date in a dynamic table with a formatted word in it**: it is displayed like the other dates.
- **Tags and board names in Arabic or Hebrew, SVG export**: punctuation is in the right place.
- **Comments**: editing, moving, resolving or deleting is refused if another account has signed in in the same browser.
- **Invitation links copied by hand**: closing the window no longer asks anything. Once the links are ready, the keyboard is always on “Copy link”.
- **Restoring removed content**: 180 objects come back three times faster, and the others wait less.
- **Large gestures and grouping of sticky notes**: the service responds better when several people do them at the same time.
- **Hidden steps, automatic classification**: several strengthened checks. [What 1.0.6 allowed](docs/security/corrigees.md#fixed-by-107).
- **Board files**: when someone adds or changes a file, your buttons no longer move under the mouse.
- **Windows**: if the window was closed during a copy, the next launch cleans up the container left behind.

## 1.0.6 · 29 December 2026

**In short**

- **One large gesture no longer makes the others wait**: a large copy, an archived board reopened, content placed, a comment followed by a whole room.
- **Many visitors at once**: their gestures are saved much faster.
- **Kubernetes with a single pod**: a request sent during a restart no longer stays unanswered for up to two minutes.
- **Everyone can invite and create rooms**: an editor invites people to their board, any member creates a room, **as soon as you update**. To reserve these permissions for administration: “Workspace administration”, “Sharing and visitors”, “What members can do”.
- **Move a board to another workspace**: a preview first says who gains and who loses access.
- **Texts**: Arabic and Hebrew are read and written in the right direction, and a text in progress is less easily lost.

**Good to know before updating**: on Kubernetes with a single pod, each restart causes an interruption about three seconds longer. The first update from 1.0.5 can still leave a request unanswered: it is the old version that is stopping. A step is added to the database while the service runs; rolling back to 1.0.5 remains possible, and the new settings are found again at the next update.

**To do before updating, if AI is configured with `CANEVIF_AI_PERSONAL_BOARDS=0`**: name the allowed workspaces in `CANEVIF_AI_SPACES`. Without this list, AI is turned off in all workspaces, and Canevif says so at startup. Before, anyone could turn it back on by creating their own workspace. [AI settings](docs/operations/ia-installation.md#limits).

### New

- **Invite as an editor**, with your own permission at most. Your links close as soon as you lose that permission; the owner sees who created each one, and can forbid it in the board settings.
- **Create a room without administering the workspace**, up to five a day. Whoever creates a room becomes its editor, administration included.
- **Move a board to a room in another of your workspaces.** Permissions from the old workspace, invitations, the visitor link and embeds stop.
- **Show facilitators to view-only visitors**: a board setting, off at first. Visitors see the facilitators’ names, and only theirs, and can follow their view.
- **Following threads**: whoever opens a comment thread follows it automatically and can stop.
- **Dynamic table, columns**: new types Number, Paragraph, Multiple choice and Web address. Changing the type does not change any value.
- **Dynamic table, choices**: a column’s choices can be added, renamed, colored, reordered and deleted. A choice still in use says in which rows.
- **Dynamic table, views**: several “Table” and “Columns” views, each with its own grouping, sorting, filters and hidden columns.
- **Words in a cell**: bold, italic, code, color and link on the selected words; “*” then a space starts a list.
- **Arabic and Hebrew**: texts are read, written and exported from right to left, whether or not they are mixed with Latin words and digits.
- **Room**: “Archived” shows the boards you archived from this room and restores them. Its tile has the … menu of its page.
- **Home page search**: results can be narrowed to a workspace or an owner. Changing workspace keeps the search.
- **Workspace name**: it can be changed in “Workspace administration”, “Overview”.
- **Invite to a workspace**: several addresses at once, one link for each, to copy all together or send from your email app.
- **View-only visitor**: “Request to edit”, at the top of the board, notifies the owner.

### Changed

- **Hidden steps of the outline**: they stay hidden in a copy, a JSON archive or a reopened version. People who cannot reveal them receive the archive without them; the window says so beforehand, and an archive of several boards says how many are missing.
- **Private mode**: no reactions during a round; in it, a visitor can reread the totals of a finished voting session.
- **Privacy and accounts of a workspace**: several strengthened checks, including for linking an organization identity. [What 1.0.5 allowed](docs/security/corrigees.md#fixed-by-106).

### Fixed

- **Sticky note written offline before a missed anonymous round**: it comes back to its author instead of appearing under their name.
- **Dynamic table**: dates follow the person’s language, in added views too.
- **Formatted words in a table**: they also show on the whiteboard and in images, PDF, SVG and image PowerPoint, and no longer only in the properties.
- **Workshop with about a hundred visitors**: when everyone is writing, a gesture is most often saved in less than a second, instead of five.
- **Comments followed by many people**: a burst of comments no longer blocks the service.
- **Duplicating a board with more than 10,000 objects, or with a video**, and **reopening a large archived board**: the others keep working in the meantime.
- **Placing or removing library content, arranging sticky notes in a grid, adding a board to favorites**: the rest of the service responds during the gesture.
- **Page left without a response**: after five seconds of silence, a read, or the creation of a board or a comment, is sent again on its own, without a duplicate.
- **Kubernetes with a single pod**: when shut down, Canevif immediately refuses new requests for three seconds, until Kubernetes stops sending it any.
- **Text made bold without a connection**: it no longer prevents writing elsewhere and is sent on its own when the connection returns. If refused, it comes back to you.
- **Caption, label or link refused**: your text comes back in “Text not added”.
- **Board protected by your organization**: a text in progress when your identity has to be verified again waits in the tab, without being displayed, then comes back to you.
- **Text longer than its object**: the line you are writing on stays visible.
- **Text closed empty, or cleared**: it no longer stays on the board. “Undo” brings back one that had text.
- **Bold, italic or color on several texts**: words that are already formatted follow.
- **“Apply style”**: the font, underline and strikethrough follow too.
- **Lines pasted in private mode**: each becomes a private sticky note.
- **Editable PowerPoint**: objects’ tags and links follow.
- **Safari and Japanese keyboard**: confirming a word no longer closes the field.
- **Log**: downloading a board’s file, alone, in a batch or as editable PowerPoint, leaves one row per person, board and day.
- **Visitor link with a passphrase**: a whole room gets in with the right passphrase. Only wrong passphrases count.
- **Signing out**: this browser forgets your recent boards, your last views and what you have read. Work not yet sent waits for you, encrypted.
- **Frozen board**: a video’s subtitles can no longer be removed or replaced.
- **Exports by area and of a selected part**: they stop at the limits of the canvas.
- **Hidden steps**: an export as image, PDF, PowerPoint or CSV contains their content only for those who can reveal them. The others get a “Hidden step” frame; a JSON export leaves without them. The export window says so beforehand.
- **Boards embedded in a site**: many readers at once no longer slow Canevif down.
- **Large boards**: opening them with several people, saving a version of them or exporting them as editable PowerPoint no longer makes the others wait.
- **First installation**: importing or duplicating a large board takes a few seconds, instead of twenty or more.
- **Invitations**: a person removed from a workspace can no longer come back with someone else’s invitation, kept from when they administered it. After a manual single sign-on, you return to your invitation. A message tells you that your own link, tried out, remains valid.
- **Read tokens without HTTPS**: the window says what is missing and with which settings.
- **Server out of space**: the page says so, instead of an error with no cause.
- **Operations**: a wrong setting is reported in French at startup; an expired directory token and lost group calls are written to the log, with what to do.
- **Windows, Kubernetes**: an update deletes the image of the version that is no longer used for rollback, and only that one.
- **Documents attached to the ZIP**: no more broken links.
- **Guide for several pods**: what to do when the PostgreSQL node is lost.
- **Planner**: its panel sets the title, names, order and addition of columns. It opens when the planner is placed, except on a small screen.
- **More than 200 selected objects**: copying, cutting and duplicating go up to 2,000 simple objects, with a single undo. With a grid, a table, a sketch or a formatted text, the limit remains 200.
- **Group and ungroup**: up to 600 objects in a single gesture, instead of 200. A group made at the same moment by another person is no longer replaced: Canevif tells you.
- **Mind maps**: a node follows the size of its text and pushes its neighbors away; locking a card locks its collapsed branch; two additions at the same instant no longer overlap.
- **Areas**: “Area only” accepts a locked object; several sticky notes go into a grid together; an area placed inside another is added to the outline, under the one that holds it.
- **Arrow whose object leaves with its area**: it stays where you saw it, and undoing brings it back.
- **Search**: “Select all” opens collapsed branches, “next” continues after a deletion, and a table shows the cell that was found.
- **While typing**: the middle button moves the view without closing the text, and the toolbar no longer covers the field.
- **Undo on an imported text**: it gets its height back.
- **End of an arrow attached to a table**: dragging it moves the arrow, and no longer changes the size of the table.
- **Fast double-click at the edge of a table**: the cell opens.
- **“End visit”** applies to all the link’s tabs, and is always shown as a departure.
- **Text in progress when the session ends**: it waits for your return in the tab.
- **“Back” on the home page** returns to the previous page instead of leaving Canevif, and the list returns to its scroll position when you come back from a board.
- **“Try again” after a refused star** repeats the gesture.
- **Visitor link opened with an account without access**: your name is already filled in, and the page no longer sends you to “Board not found”. “Back” no longer announces an expired link.
- **Account deactivated in a workspace**: the page for a board that cannot be found says so and lets you request your reactivation.
- **Writing at the edge of the screen or under a panel**: the view slides to show what you type.
- **Searching in private mode** also finds your own objects.
- **Changing your name during a presentation**: the others see the new one right away.
- **Resolved comments**: an old thread never opened no longer appears as “Unread” after the update; a new reply does.
- **A visitor’s comment**: if the sticky note disappears or the link is removed while they are typing, the whole sentence comes back to them, and nothing is placed on the board. Starting another comment no longer erases the first one.

### Operations

- **Password sign-ups**: 300 per network address in five minutes, enough to sign up a whole room. `CANEVIF_REGISTRATIONS_PER_NETWORK` changes this number.

## 1.0.5 · 29 December 2026

**In short**

- **Your text and other people’s**: object locked, deleted or changed while you write, outage, second tab, private mode: the text comes back or is merged, instead of being lost.
- **Undo and redo**: a gesture stopped by a lock or by another person no longer blocks the earlier ones.
- **Arrows**: no more hooks between nearby objects; the outgoing and return arrows move apart.
- **Tables**: typing in a new row or column, pasting a range and working as a pair without errors.
- **Workshops**: a brief outage no longer stops the presentation; voting, timer and private mode pick up where they were.
- **Phone and keyboard**: pinching zooms everywhere, and the keyboard stays where you were.
- **Installation**: `-Restaurer` on Windows, an update script on Linux, and stops that say what to do.

**Good to know before updating**: nobody has to sign in again since 1.0.4. A step is added to the database while the service runs, and rolling back to the previous version remains possible.

### New

- **Windows, restoring a copy**: `canevif.ps1 -Restaurer`, followed by the copy’s folder, brings back your accounts and boards. Today’s data is copied first. Like any restore, it closes the links and sessions of the copy.
- **Linux, update and rollback**: a script keeps all the settings of the running Canevif, backs up the database and builds the new version before stopping the old one. Use the new line from the [guide](docs/operations/installation.md#linux-with-docker).
- **Kubernetes on a PC**: `-Sauvegarder` copies the database on demand. The nightly backup catches up if the PC was off.
- **Your organization’s PostgreSQL database with several pods**: a ready-made component.
- **PDF and PowerPoint by area**: the pages really follow the order of the outline, sticky notes and texts included; areas that are not in the outline come next.
- **CSV export**: color and size of each object, and a part of the board to frame.
- **PowerPoint with a chart**: it can be imported. The chart is not carried over, and the preview says so.

### Fixed

**Write, paste and tag**

- **Object locked or deleted while you write**: your text comes back to you right away, with the end of your sentence.
- **Ctrl+Z in a text**: it undoes a word, no longer a letter. Shortcuts also work with a Russian or Greek keyboard.
- **Typing right after Tab**: the second text is no longer lost if you finish it before the next sticky note opens.
- **Broken words**: the text shrinks before breaking an ordinary word. Quotation marks stay with their word.
- **Long document**: beyond a hundred paragraphs, it is pasted as several texts, and a single Ctrl+Z removes them.
- **Lists**: an indented list can be pasted, and Backspace removes a bullet.
- **Tags**: each has its own chip as long as there is room. Choosing a color for a known name changes it across the whole board.
- **“Arrange in a grid”**: a row placed by hand keeps its order.
- **Visitor pasting a text with a link**: the text is placed, without the address.

**Select, move and work in several tabs**

- **Same note written offline in two tabs**: both texts are kept, without a duplicate. If they cannot be merged, yours comes back in “Text not added”.
- **Deleting an area or a table with its content**: if an object arrives in it while the question is open, nothing is deleted and the page says so.
- **Locked planner**: a column can no longer be added to it or removed from it. The page asks you to unlock it first.
- **Locked background**: `Shift` and dragging from a locked shape or image draws a selection frame.
- **`Ctrl+Alt+N`, `M`, `X` and `L`** repeated place objects side by side, no longer on top of each other.
- **Handles**: clicking a handle no longer changes the size. A small object seen from afar follows the right corner, and an object reduced to the minimum keeps its opposite edge in place.
- **Position and size in Properties**: Enter confirms, and an impossible value brings back the real one. An object placed outside its area leaves it.
- **Aligning areas** takes their content along, and each keeps its own.
- **Eraser**: a selected drawing keeps all its pieces selected after a cut.
- **Connectors**: putting an end back in the same place no longer adds a step to undo.
- **Keyboard**: after Esc, `Alt+H` enters the selected group again.
- **Cursor chat**: the bubble no longer hides under the toolbar.
- **Kanban on a phone**: dates are shown in full.

**Undo and redo**

- **Gesture stopped by a lock**: it waits, and the older ones are undone. Once the lock is lifted, it is undone in turn.
- **Several objects changed together, one of them deleted by someone**: the change is undone on the others.
- **Object taken out of an area that is then locked**: it returns to its place, and the page says that it is no longer in the area.
- **Restored object**: it returns to its rank, between what it covered and what covered it. Copies keep their order too.
- **`Ctrl+Z`** also works from a settings slider.
- **Single click in a selection of several objects**: it keeps only the clicked object. Dragging still takes everything.

**Tables and cells**

- **“+” of a row or a column**: the name is typed right away in the new cell, instead of choosing a tool.
- **Two people in a table**: no more errors when everything is saved, and each undoes their own typing without touching the other’s cells.
- **Column of a dynamic table**: a click on its name shows its commands. A type that its values do not allow is grayed out.
- **Pasting cells**: the table shows all the text, and can arrive as a dynamic table. A copied column is pasted back as a column.
- **Checkbox cleared, then text typed right away**: the text is saved.
- **Double-click near a line**: the neighboring cell opens. The object toolbar no longer hides the column handles.
- **Very large tables**: zooming is less jerky.

**Large boards and long tasks**

- **Importing, duplicating or reopening a large board**: other people no longer feel a pause in the meantime. The new board appears all at once, when complete.
- **Copy restarted after an outage**: it returns the one already made, instead of creating a second.
- **Batch import, keywords and transcription**: each account has its turn; a very active account no longer takes all the slots.
- **Arrows between nearby objects**: no more hooks. The bend is placed in the middle, and two nearly aligned objects are connected by a straight line. Paths made by hand do not change.
- **Outgoing and return arrows between two objects**: the two arrows move apart, and so do their texts.
- **Text of an arrow**: it wraps, then shrinks, before being cut off.
- **Several selected arrows**: style, ends and path change together.
- **Two objects created on the same side**: the second is placed next to the first, instead of hiding it.
- **Arrow copied on its own**: it keeps its length and its path. `Shift` also straightens a connector drawn in empty space.
- **Connected object deleted**: the arrow stays where you saw it, and undoing reattaches it.
- **Collapsed branches of a mind map**: they are copied, resized, searched and replaced with the map.
- **Align and arrange**: an idea takes its branch along, and a rotated object counts as it is seen.
- **Full area**: the next sticky note is placed entirely outside, no longer straddling the edge.
- **Grid area**: same gray outline as other areas, unless a color is chosen.

**Phone, keyboard and display**

- **Pinching with two fingers** on a card, a private note, a cell, a comment or a crop zooms the board, instead of moving or changing the object. While you write, the page no longer grows.
- **Keyboard**: after a button that turns off or disappears, you stay in the same place instead of starting again from the top of the page. In that case, `Delete` waits for your next gesture.
- **Panels**: Comments and Multiple-choice poll take the keyboard when they are opened with it. Esc also closes the Activity log, the Chat and the Multiple-choice poll.
- **Swiss or German keyboard**: `Ctrl+-` shrinks the page again instead of opening “Actions”.
- **Phone in landscape**: the toolbar, the tool panels and the settings stay whole and scroll.
- **Stylus**: it moves an object even with the palm resting, and its button opens the menu.
- **With a finger**: the fields of windows and panels use larger text.
- **High contrast and dark backgrounds**: colors, the selected tool and row numbers are visible.
- **Dynamic table**: the “+” no longer passes over an open list, and the whiteboard no longer slides when you go through the columns with the keyboard.
- **Mind map instructions**: visible on a computer.

**Exports, received files and versions**

- **Background of a text**: kept in the JSON export, in a saved version, in the board created from it and in what you recover from it. Versions already saved do not have it. An older version of Canevif refuses a JSON file that contains such backgrounds, without creating anything.
- **Versions**: they keep the board’s background, and the milestones too for automatic versions.
- **Duplicating a board**: the starting view, the canvas size and the cover follow. Trying again after an outage no longer makes two copies, or two versions.
- **SVG**: formatted words in shapes, spaces, transparency and cell addresses.
- **Editable PowerPoint and Visio**: texts centered in their shape; mind map branches in Visio.
- **Received images**: an incomplete photo is refused instead of being half placed. SVG drawings in em, in rem or with old accents. Image copied from a document.
- **Received PDFs**: form answers visible, pages scanned at 600 dots per inch.
- **CSV and Excel**: “2,5” stays whole in a semicolon-separated file; a small sheet is imported next to a long one.
- **Outages**: the paste choice and the Word import window stay open; a crop whose response was lost can be undone. JSON export and import leave time for a slow connection.
- **Object locked by someone**: the address you were typing in its properties is given back to you.
- **Ctrl+P**: the board keeps its proportions, without the interface.

**Data and copies**

- **Data missing from Docker or the cluster**: the script says so instead of silently starting from an empty database.
- **Docker set to another context**: the Windows script stops without touching the other Canevif, and says how to return to the right one.
- **Disk full during a copy**: no more incomplete archive that looks like a good one.
- **Visitor link key**: copied even if the Canevif container has been deleted.
- **Restore guide**: corrected commands for Kubernetes and OpenShift, with one or several pods.

**Blocked installations and updates**

- **Windows**: the update goes through even if the previous image was deleted from Docker. A port already in use is announced before any change. An interrupted first installation resumes; if its database is unusable, the script says how to recreate it.
- **Line to paste**: it reuses the folder already downloaded, no longer leaves an incomplete folder and stops if the network freezes. It accepts a proxy with a password.
- **Kubernetes**: Canevif starts even if the external DNS does not respond.
- **Database certificate** made on a day when the clock was ahead: it is remade on its own with Compose and on Windows.

**Comments, sharing and search**

- **“Share my cursor”** stays off once unticked, after a reload and in all your tabs of the same browser.
- **Long thread**: another person’s reply no longer takes you back to the bottom. Replies have the same order for everyone, and “Unread” follows across your tabs.
- **Resolved thread**: a reply written after it was resolved is marked “Unread” there.
- **Mentioning the same person often**: beyond ten times in ten minutes, the comment is still sent, without a new notification for them.
- **“Activity”** stays expanded when it refreshes.
- **Following with a finger**: touching an avatar opens its menu, and the view no longer jumps. “Summon everyone” works right after “Ask others to follow you”.
- **Search**: « l'école » finds « l’école », « coeur » finds « cœur », and non-breaking spaces no longer get in the way. Descriptions, tags and branch labels are found in all modes.
- **“Show everything”** shows very spread-out content and hidden steps. **100%** keeps the center of your view. `Ctrl` and the wheel over a toolbar zoom the board, not the page.
- **Browser tab**: it has the name of the board or the page.
- **Invitation link**: opening it yourself to try it no longer destroys it, if the board is yours or if you administer the workspace.
- **Workspace or room**: trying again after a lost response no longer creates a second one.
- **Creating an account**: the address already typed stays. A board’s menu scrolls in a short window.

**Present, vote and facilitate**

- **Presentation**: a brief outage no longer stops it for everyone; the place is held for thirty seconds. Esc closes the notes first. Members are told when it ends, and everyone returns to their earlier view. People who have not joined it can again arrange and delete in the areas. A voting session’s bar no longer hides the presented title.
- **Voting session**: a vote placed on an object that is then hidden can be taken back. A private text to recover no longer hides the next voting session. The setup in progress stays if the facilitator role is removed. The text of a hidden step or a linked copy never appears in the results, even once the object is deleted.
- **Activities**: the choices of a poll with several answers are readable, and long answers placed in a grid are no longer cut off.
- **Timer**: it continues during an outage, and changing the sound no longer erases “Time’s up”.
- **Private mode**: a paste that is too long says what was cut. Deleting a note from another tab, or revealing while someone is typing, gives back the text in progress. A drawing interrupted by a removed permission is reported.
- **Visitor links**: extending a link extends the open visits, up to seven days after it was created. A closed visit says why. The timer no longer passes under the voting bar.
- **`H` held down** gives the laser even from a toolbar button.

### Improved

- **Disk space**: on Windows with Docker, the image of a version no longer used for rollback goes at the next update.
- **Several pods**: they spread across different nodes when possible, even without a zone label.
- **Messages**: impossible network address, empty AI key, missing volume, pod without room and expired certificate are named.
- **For facilitators**: `Ctrl+Shift+click` on a locked object lets you move it, and `Ctrl+X` cuts it. The others are still held by the lock.
- **Sticky note with a drawing**: its toolbar opens the sketch, with the pencil and the eraser.
- **Outline**: a step can be dragged with the mouse by its whole row or tile.

### Changed

- **Open activity**: a “Reply” banner announces it to everyone.
- **Private mode**: “Reveal all” becomes “End”, on the right, as for a voting session. Whoever starts it also reads its explanation.
- **Voting session**: object types can also be chosen for a selection or a part of the board. Deleting a voting session asks for a clear confirmation.
- **Presentation**: full screen returns to the toolbar.

## 1.0.4 · 28 December 2026

**Good to know before updating**: over HTTPS, everyone signs in again once. With several pods, this can happen twice during the update, until the last pod is replaced, and a sign-in through the organization started at that moment may have to be done again. What you did during the downtime is saved after you sign in again.

### Fixed

- **`Delete` and `Backspace`** delete an object only from the board, never from a button, a panel, a menu or a field. Same rule for `Ctrl+X` and `Ctrl+D`, and for visitors.
- **Selected cells**: `Delete` clears them, instead of deleting the whole table after a cell’s menu.
- **Height in Properties**: correcting it no longer deletes the sticky note.
- **Windows**: Esc, the cross or a click outside no longer discard a long entry; the page asks first. A click outside no longer discards a name in progress either.
- **Returned text**: if another person deletes the object, removes your access or starts a private mode while you write, your text comes back in “Text not added”. The same applies if the server refuses it afterwards or if the session ends.
- **Board properties and description**: they no longer overwrite what another person has just written.
- **Comments**: you can keep typing without waiting for the server’s response, and a reply comes back if its thread is deleted.
- **Archiving during a private mode**: the window says how many private objects will be lost and asks you to confirm.
- **Photos**: added while you write, present or lose the connection, they are placed afterwards. If your permission to edit is removed, the page says so.
- **Cropping**: it stays open if someone moves the image, and says why it closes.
- **JSON export**: lighter, so refused less often on import. It warns if it exceeds 15 MB and counts the files it does not take along.
- **Tables**: dates sorted by time, “1 200” counted in sums, year “27” read as 2027. Ticking no longer erases a text.
- **Excel and CSV import**: postal codes, phone numbers and percentages as in the workbook. Hidden rows, columns, sheets, slides and objects: left out and counted.
- **Cell with a word in bold**: can be written, merged, duplicated and deleted like the others, and keeps its bold.
- **Several cells**: `Ctrl+C`, `Ctrl+X` and `Ctrl+V` work there. An Excel range with a quotation mark is no longer refused. A paste that is too long says what was cut.
- **Writing right after a double-click in a grid**: the first letters are no longer lost.
- **Areas**: `Ctrl+X` cuts a planner; a text can be enlarged there, an icon can change color there; what you align or connect outside an area no longer leaves with it.
- **Drawing**: a long stroke no longer stops partway. A held arrow is undone in one go.
- **Private mode**: a series of a hundred sticky notes is saved in a few seconds and is no longer lost at the reveal.
- **After an outage**: deleting an object no longer erases what another person wrote or locked in it in the meantime. It stays, and the page says so. Same rule for visitors.
- **Two people writing in the same sticky note right after moving it**: your two texts are merged, instead of a refused draft.
- **`Ctrl+Z` several times in a row, during a save**: the latest gestures are undone in order, without missing one.
- **Connection lost or permission removed in the middle of a word**: the whole word is saved when the connection returns, or comes back to you.
- **Page reloaded at the moment a text is refused**: the text no longer disappears with it.
- **“Text not added”**: this window waits until you have finished your sentence before opening.
- **Undoing, redoing, or deleting a table row with its content**: what another person has just changed there stays too.
- **Sign-in renewed while you fill in Properties**: the draft of a grid or an image description stays in front of you.
- **Page closed with changes pending**: another of your tabs on this board saves them right away, without overwriting more recent work.
- **Permission to edit removed during sending**: every lost change is reported, even a simple move.
- **Large selections**: moving 1,000 objects is saved in about 3 seconds, instead of 15. Beyond 600 objects with an area, the page says why nothing moves.
- **`Tab` without a connection**: it opens the next sticky note, as when online.

### Changed

- **Search**: `Delete` no longer deletes the object from a result. Return to the board first, with a click or with `Alt+=`.

### Improved

**Accounts and sign-ins**

- **My account** shows the linked organization identity and lets you remove it. A recent link is flagged on the home page. Changing your password also offers this removal, ticked in advance.
- **Sign-in**: several people in the same room get in together, including through a link protected by a passphrase. A device already used keeps its own share of attempts.

### Operations

- **Temporary password** (`manage-accounts.mjs password`): it also removes the linked identity. `--keep-identity` keeps it.
- **New commands** `identity` and `address`: view or remove a linked identity, list and release an address that nothing proves. [Guide](docs/operations/sso-installation.md).
- **Microsoft Entra directory**: a suspension sent as text is accepted.
- **Restore**: the backup’s sessions, visit links, embeds, tokens, invitations and general access by link are closed, even when only changing machines. The command announces it, then counts them. Recreate the links you need.
- **Several pods**: on a very busy machine, pages come back faster when a pod is replaced.
- **Token API and participation in activities**: each network has its own share of requests.
- **Installation on Windows**: a proxy’s password is no longer displayed in the window.

## 1.0.3 · 28 December 2026

Fixes for 1.0.2. **Update recommended for everyone**: a sketch or a cell’s text is no longer lost. PostgreSQL does not change.

### Fixed

**Lost drawings and texts**

- **Sticky note sketch**: if a private round starts, your strokes become private drawings. If the connection drops, or if the sticky note changes, even at the instant your finger lifts, the page keeps them and offers **Place my drawing**. Leaving the board with a sketch open warns you first.
- **Table**: several cells refused in a row all come back, in a window to copy from.
- **Private drawing not yet saved** at the end of the round: the page gives it back to you.
- **Undo and redo with several people**: what another person has changed since stays, even after an outage, and the page says so.
- **Cells written offline, then page closed**: if they are refused when the connection returns, their text comes back to copy.
- **End of private mode while you write or draw**: the whole sentence, the object in progress, an image or a CSV still loading come back to you, instead of going onto the board.
- **Comment, note or field closed by someone else** while you write, for example by “Ask others to follow”: the rest of your typing no longer acts on the board. The end of a comment joins its draft.
- **“Text not added”**: this window now closes only with a button, not with Esc or a click outside.
- **Permission to edit removed during an outage**: the page also says that drawings or images were not saved.
- **A card’s date typed with the keyboard**: it is saved whole, when leaving the field or with Enter. Before, year 2 or an empty date was sent to everyone.
- **Background of a text**: kept when copying the text and when duplicating the board. The JSON archive does not contain it yet.
- **Note opened during a save**: the space at the start is no longer swallowed.

**Private mode without authors**

- A text or a sketch carried over at the start of the round takes ordinary paper, ink and thickness, so as not to point to its author.

**Gestures**

- **Redo**: a copy whose type was changed comes back in that type. The shortcut also works in a cell where nothing is written.
- **Undo everything, then redo everything**: after a formatted copy, a sticky note’s text is no longer missing. A mind map node and a table placed in a cell get their size back.
- **Tool dragged from the toolbar**: it always places its object, even if the board takes back the cursor during the gesture.
- **Wheel**: it also scrolls over the line between two rows of a table.
- **Text written by someone else**: it no longer disappears for a moment when it is saved.
- **Snow** that could not load: requested again on its own.

### Improved

- **Server**: a page that no longer reads its responses no longer holds memory.
- **Page that could not open**: it opens on its own as soon as the server responds, at the same address.
- **Words**: “post-it” everywhere in French, “sticky note” everywhere in English.
- **Screen reader**: “Connected object created” is also announced to a visitor.
- **In English**, « Étape masquée » is translated on a board’s small picture.

## 1.0.2 · 27 December 2026

Fixes for 1.0.1. **Update recommended for everyone**: it prevents several losses of text and tightens security. PostgreSQL does not change.

### Fixed

**Lost texts and gestures**

- **Visitor**: what they type during an outage is no longer lost. A slow connection no longer puts them out with “This link has expired”.
- **Private mode**: a text refused by the round comes back to its author, even if someone has deleted the note in the meantime. The label of a connection they were writing at the start comes back to them too.
- **Outage during a gesture**: a moved object, a stretched area or an arrow in progress stay where you released them, and are saved when the connection returns.
- **Vote that arrived after the end**: the page says so, instead of letting you believe that it counted.

**Writing one after another with Tab**

- Visitor, in a grid area: `Tab` opens the next sticky note, instead of losing what is typed.
- In a template, `Tab` moves to the next empty sticky note. In a full area, the next note is placed below, without leaving it.

**Undo and redo**

- A shape written in, undone then redone, gets its text back.
- An object deleted then restored keeps its earlier steps: position, size, formatting.
- The copy of a table can again be undone after it has been edited.
- The choice of who can unlock is no longer lost if you leave the object right away.

**Opening Canevif**

- If the server is missing or slow, the page waits for it, instead of showing the sign-in or staying blank.
- A session closed elsewhere leads back to the sign-in.
- An invitation already accepted leads back to where it led. A full workspace says so before the invitation is sent.

**Security**

- A permission removed while a response is being prepared is checked again before sending.
- The server closes its files as soon as a transfer is interrupted.

### Improved

- **Snow**: it settles on the top edge of sticky notes. Still off by default, and only for yourself.
- **Templates**: what you add is placed in front, and texts are readable on the “Night” background. Boards already created do not change.
- **Files**: a CSV from Excel is imported with its accents; a colored area is exported to editable PowerPoint.
- **On-screen texts**: “Post-it” everywhere, more readable small gray texts.
- **Search**: « coeur » finds « cœur », and the other way round.
- **Very long texts and dashed outlines**: displayed faster.
- **Home page and administration**: long, Arabic or Hebrew names properly cut, members of a room counted, panels opened on screen.

### Operations

- A wrong setting at startup is reported in one sentence; a misspelled switch is announced.
- The log says why a single sign-on is refused, without personal data. The screen gives a code that finds the line.
- A PostgreSQL failure, including a full disk, is named in the log.

## 1.0.1 · 27 December 2026

Fixes for 1.0.0. **Update recommended for everyone**: in 1.0.0, a right-click could freeze the page. PostgreSQL does not change.

### Fixed

- **Page frozen by a right-click**, or when selecting several objects. It happened in rare places, after a move or a drawing at a zoom other than 100%. What was saved was not affected.
- **Private mode**: a text written during the round but received after its end is no longer shown to everyone. It comes back to its author, who chooses whether to show it.
- **Text refused in private mode**: it is no longer sent again on its own after the end, and correcting it no longer wrongly displays “changed by someone else”.
- **Object released or text written by another person**: it no longer goes back for a moment to its old place or old content when the network or the server is slow.
- **Server frozen for a few seconds**: active people are no longer disconnected when it wakes up.
- **Browser storage blocked**: your changes are still sent after three seconds, with a warning.

### Improved

- **Snow**: real flakes, which fall in the board and follow it when you move around. It stays off by default, and only for yourself.

### Operations

- Deleting the volumes of the old name better checks that they really are Canevif’s, and that the keys have been copied.
- `jose`, the single sign-on library, moves to version 6.3.1.

## 1.0.0 · 26 December 2026

First numbered version.

### Using it

- A boundless board: sticky notes, text, shapes, arrows, drawing, images, icons, areas, tables, mind maps and 28 templates.
- Together: live cursors and typing, following a person, comments, mentions and reactions.
- Workshops: timer, voting sessions, private mode, polls and quizzes, shared presentation.
- Sharing by person, by link, or with visitors without an account.
- Imports from PDF, Excel, CSV, Word, PowerPoint, Visio, Draw.io and Mermaid. Exports to PNG, PDF, SVG, PowerPoint, CSV and JSON.
- Interface in French and in English, usable with the keyboard and on a phone.

### Operations

- **A single line to paste on Windows**, to install or update, with Docker or Kubernetes. Otherwise, Docker Compose, or Kustomize on Kubernetes and OpenShift.
- **`-MettreAJour` follows the numbered versions**, published and checked. The one from an earlier version does not see 1.0.0: use the line to paste.
- PostgreSQL 16.16 is the only database. One or several pods.
- **An x86-64-v3 processor, with AVX2, is required**: the Windows scripts check it before stopping the version in place. [Check it elsewhere](docs/operations/postgresql.md#required-processor).
- Node.js 24.24.0.
- An update removes the leftovers of the old name on its own. `-EffacerAncienNom` also deletes, on request, the old volumes.
- Downtime measured for the PostgreSQL update: about 15 seconds with Docker, 25 with one pod, 7 to 8 with several pods.
- OpenID Connect single sign-on, SCIM directory, audit log, general administration.
- OpenAI-compatible AI, absent until it is configured.

### License

- Canevif is placed in the public domain, by The Unlicense.

What has not been tried is in the [known limits](README.md#known-limits-and-verified-environments). The trial versions from before 1.0.0 remain on the [releases page](https://github.com/jpfroud/canevif/releases).
