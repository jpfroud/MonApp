# Move from Mural: guide

| You are… | Path | What you need |
|---|---|---|
| **one person, with their boards** | [The PDF](#for-yourself-in-one-minute) | To be a member of the board in Mural |
| **a whole organization** | [The extraction folder](#for-the-whole-organization) | A Mural application, Node.js and an administrator |

Only one real PDF export has been converted and compared with the original. The rest has been tried only with made-up PDFs and a fake server. **The first real trial is done on two or three boards with nothing at stake**, and is compared with the original.

## For yourself, in one minute

1. In Mural, open the board. Click the arrow to the right of its title, then **Download mural**. Choose **PDF file**, keep **All content**, then **Download**.
2. In Canevif, on the home page, click **Move from Mural** and drop the file. You can also drop it anywhere on the page.
3. Look at the preview, correct the name, then **Create my board**. Only you can see it as long as you do not share it.

| Editable | Simplified | Missing |
|---|---|---|
| Sticky notes, texts, shapes, arrows, areas | Images and unrecognized drawings: an image in their place. Font. Path of elbow arrows | Comments, votes, authors, tags as such, history |

- **Not allowed to export?** According to Mural’s help, only members of the board can. Ask one of them for the file.
- **Very large board**: 10,000 objects and 6 MiB at most once converted, 100 MiB for the file. Beyond that, “Selection”, in Mural’s export window, splits the board.
- **Copy and paste, CSV**: they bring over only the texts of the sticky notes. A ZIP archive is useful only if it contains a PDF or a CSV.
- **Confidentiality**: the file is read on your device and Canevif never talks to Mural. A PDF contains everything the board shows, **even under another object**. Review before sharing.
- **Disappointed with the result?** “The result doesn’t look like the original?” saves a diagnostic: numbers about the structure of the file, without text, images or names. Review it, then attach it to a report. Do not send the PDF.

## For the whole organization

### Before anything else: Mural’s terms

The organization reads Mural’s terms and its contract with Mural before running the tool, then decides. To check at least:

- using the API to copy its own boards is permitted, including to import them into another tool; read section 2.5 in particular;
- creating an application in Mural and the Enterprise key are permitted by the organization’s administrator;
- the people whose texts, names and email addresses will be copied are informed of it if your rules require it.

The `--conditions-lues` option attests to this reading. Do not add it without having done the reading. Canevif never connects to Mural: only the tool does, on your machine, with your access.

### Who can read what

The tool reads the boards of which **the person running it** is the owner or a member. Mural does not describe any additional permission for an administrator. With an Enterprise key, the tool also counts the boards it could not read and records their owner in `export.json`.

For these boards:

1. their owner runs the tool themselves, then imports their folder;
2. or they add the person running the tool to their board;
3. or Mural’s PDF export serves as an archive.

A board that no longer has any members can only be recovered by this last route.

### 1. Extract

You need Node.js 24 and a copy of the repository, on a trusted computer.

1. In Mural, create an application with the redirect address `http://localhost:8717/retour` and read-only access to workspaces, rooms, boards and your identity.
2. Put its identifier and its secret in the `MURAL_CLIENT_ID` and `MURAL_CLIENT_SECRET` variables, without writing them in a shared file. `MURAL_ENTERPRISE_KEY` is optional.
3. Run the tool, then open the address it shows:

```sh
node tools/mural-export/index.mjs --dossier ~/export-mural --conditions-lues
```

`--espace <id>` limits the export to one Mural workspace. Running it again with the same folder resumes where the tool stopped and rereads only what has changed.

**Mandatory proxy.** Set `NODE_USE_ENV_PROXY=1` and `HTTPS_PROXY` before the command, otherwise the connection to Mural fails.

**Network.** Images are requested directly at their address, without a proxy or redirection, and an internal machine is never contacted. Behind a mandatory proxy, they are missing: a frame marks their place.

**The folder is confidential.** It contains the texts, the images, the names and the email addresses, and also **the text of the elements hidden in Mural**, which Canevif does not import. No token is written in it. Keep it on an encrypted disk, do not send it by email and delete it once the import has been checked. The downloaded reports also quote texts.

### 2. Import for the whole organization

Reserved for the workspace owner: **Administration › Move from Mural**.

1. First invite people to the workspace, with the same email address as in Mural. A board goes only to a person who is already a member: the import creates no account, no invitation and no access.
2. Choose the folder. **The dry run writes nothing.** It shows the boards to be imported, already imported or impossible to bring over, the owners found or unknown, and the planned rooms.
3. Choose the room for each group. A room that already has members will show them the boards: the screen says so.
4. Import. Keep the page open; “Stop” acts between two boards.

**Unknown owners.** Their boards go into the “Mural · unknown owner” room, in the name of the person importing. That person can then transfer them.

**Sharing to be redone.** Only the board’s owner and the members of the chosen room have access to it. The other people from Mural are not invited again.

**Limits of a workspace.** 200 active boards, 20 rooms, 100 boards per room. Beyond that, split the import between several workspaces.

**Run again.** A board already imported is never created again, even if it has changed in Mural: the dry run reports it. To bring over the recent version, undo or archive the old one.

**Undo.** “Previous imports” archives the boards of an import that nobody has used. A board that has been edited, shared, commented on, added to favorites or used for a voting session or an activity stays in place. Their owner can restore an archived board for 90 days. If you import again after undoing and then restore the old board, you will have both.

### 3. Import a folder for yourself

On the home page, **Move from Mural › Other ways to do it › Import this folder**. Choose the folder, then the boards. They are created in your name, without access for anyone else. A board already brought over is reported; “New copy” deliberately creates a second one.

Without a folder: [the PDF](#for-yourself-in-one-minute).

### What comes over and what does not

| Brought over and editable | Simplified | Not brought over |
|---|---|---|
| Sticky notes, texts and their formatting | Font, sticky note borders | Freehand drawings: Mural does not provide them |
| Common shapes | Rare shapes, replaced by a similar shape | Grids: their content is not documented |
| Connectors and their label | Elbows; multiple labels merged | Elements hidden in Mural, and what depends on them |
| Areas and their content | Automatic arrangement of areas | Content of attached files: a frame bears their name |
| Images, 300 at most per board | Images reduced in size | Drawing of icons: a frame bears their name |
| Tags, links, locks | Comments and voting results, as sticky notes to the right of the board | Who voted, who created what and when, the history |

Each import gives a report with the place of each loss. A board of more than 6 MiB once converted is refused: split it in Mural.

### Check after the first real trial

Open the board next to the original and check: the position and tilt of the objects, the ends of the arrows, the size of the texts, the tags, the cropping of the images, and above all **that no hidden element appears**. The list of points that Mural’s documentation leaves open is in the [batch sheet](../../specs/018-experience-mural/lots/45-migration-mural.md) (in French), in the section on what to confirm at the first real trial. At the slightest doubt, undo the import and keep the folder until the problem is fixed.
