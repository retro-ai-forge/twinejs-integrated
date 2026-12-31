# Twine and SugarCube inside The Wudlands

How the integrated Twine editor and SugarCube 2.37.3 behave inside, what of that is dangerous or awkward for a server-authoritative game, and how we cope with it: the story check, the editor's protections, and the engine that runs SugarCube in Node.js with jsdom.

Updated 2026-12-12. The platform side lives in the main app repository: services and their rights, the story's way from submit to live, and how `serverless-wudlands` controls every adventure (the story stack with side stories and fights, checks, Legend, endings) are in `ARCHITECTURE.md`. What a story may contain is in `docs/STORY-RULES.md` ("the story rules").

## Status

| Part | State |
|---|---|
| Editor with cloud sync (`twine_stories`) and the Image Manager | Built |
| Built-in story formats only (Paperthin, SugarCube 2.37.3) | Built 2026-11-20 |
| Sealed frame for every story run in the editor | Built 2026-11-20; no dialogs and no network since 2026-11-21 |
| Review copies (a submission opened in a reviewer's editor) | Built; re-checked when opened, since 2026-11-21 |
| Story check (`backend/story_rules/`, `_check_twine_syntax`) | Built 2026-11-20; story name, `stylesheet` tag, tags and story fields since 2026-11-21 |
| Story check tested against the real SugarCube | Permanent test since 2026-11-22 (`engine/test/rules.test.js`): every Accepted example of the story rules plays without an error |
| Engine (Node.js + jsdom + SugarCube) | Built 2026-11-22 in `engine/`: `/start`, `/step`, `/move`, `/health`, both worker modes, the limits, the Docker image (`npm test`) |
| Engine services `engine-test` and `engine-live` | Deployed 2026-11-22 in the private network without a way out (`scripts/deploy_engines.sh` in the main app, with its checks); not called by the backend yet |
| `TestCharacters` loaded into the editor's Test, Run here and Play | Built 2026-12-10 (`src/util/test-party.ts`, `testPartyScript`; `engine/test/test-party.test.js`) |
| Printed values shown as plain text (runtime change) | Planned |
| Editor placeholders for skill checks, fights and side-story results | Planned |

## What SugarCube 2.37.3 does that matters

Read from the bundled `public/story-formats/sugarcube-2.37.3/format.js` and verified by playing crafted stories in it (2026-11-21). SugarCube is built for stories that run in the reader's own browser, so it runs a lot of story text as JavaScript. Each line here is answered by the story check, the editor or the engine.

| SugarCube | Consequence | Our answer |
|---|---|---|
| Runs a link's text as an expression (`Wikifier.helpers.evalText`): `[[alert(1)\|Cave]]` runs | Code in any link or button text | Link and button texts are plain words (story rules) |
| Runs a link target that names no scene (`evalPassageId`) | `[[Go\|alert(1)]]` runs | Every target must be an existing scene |
| Runs setters (`[[Go\|Cave][$x to …]]`) and `<<link>>`/`<<button>>` bodies on click | Code on click | Only the listed forms, typed expressions |
| Runs every expression: after `to`, in `<<if>>`, `<<print>>`, `<<case>>`, macro arguments including backquotes | Code anywhere a value is expected | A typed expression grammar with no other words |
| Runs an image source that names no scene, like a target | `[img[alert(1)]]` runs | Only uploaded file names; the editor rewrites them to `https://…` bucket URLs, which then read as a label and a comment |
| Evaluates HTML attribute directives (`@attr`, `sc-eval:`), `data-setter`, `data-passage`; `<html>` passes raw HTML | Code in HTML | HTML tags with only `class` |
| Decodes the story's name and shows it in the sidebar as markup at every start (`UIBar` `setDisplayTitle`); also puts it inside a JavaScript string (`generateName("{{STORY_NAME}}")`) | `</title><script>…` in a name ran; a backslash or line break stops SugarCube from starting | The name is plain words, at most 100 characters |
| Renders the sidebar and special scenes at start even when nothing shows them (`codePassageNames`: `PassageReady`, `PassageDone`, `PassageHeader`, `PassageFooter`, `StoryAuthor`, `StoryBanner`, `StoryCaption`, `StoryDisplayTitle`, `StoryInterface`, `StoryMenu`, `StoryShare`, `StorySubtitle`, `StoryInit`) | Their code runs, in the engine too | All refused except `StoryInit`, which is checked like a scene with stricter rules |
| In a Twine 2 story sets aside only `init` and `widget` passages (`codeTagNames`); `script` and `stylesheet` passages are ordinary scenes | A `stylesheet` passage is a playable scene, links and all | The tags `init`, `widget`, `script` and `stylesheet` are refused |
| Splits a macro's arguments at spaces and reads an argument as an expression only in backquotes: `<<goto either("P1", "P7")>>` looks for a scene named `either("P1",` and never jumps (played 2026-11-21) | A random jump written plainly silently fails | Only two backquoted shapes are accepted, `` `either("P1", "P7")` `` and `` `"P" + random(1, 30)` ``, with written-out names and whole numbers; both played in SugarCube, each scene about equally often; the plain forms get a hint |
| Splits a passage's tag attribute at spaces | One tag `x widget` becomes a widget passage | Tags are single words without spaces |
| Skips `Twine.private` and `annotation` passages; uses a `Twine.image` passage's text as an image source | Hidden scenes; images from anywhere | Media tags refused; skipped passages are still checked |
| Runs the Story JavaScript at start | Code with no limits | The Story JavaScript must be empty; the platform adds its own runtime |
| Needs Web Storage, reports fatal errors with `alert()`, waits until `$(window).width()` is above 0 | Won't start in a sandbox without storage, nor in jsdom | Memory storage and an in-page error box in the sealed frame; a viewport shim in the engine |
| A restored state renders its scene again, commands included | Changes would be counted twice, and a random number drawn while the scene is shown would be drawn again | The engine counts only what follows the restore (see "Counting each change once"); random numbers are seeded, so the scene shown again draws the same ones (see "Random numbers in a story") |

## The story check

The main protection, in the main app: `_check_twine_syntax` in `backend/submission.py` with the `backend/story_rules/` package, the rules in `docs/STORY-RULES.md`. It runs on submit, on a reviewer's Save review, on Approve, and when a review copy is opened (see "Review copies").

- **Only the reviewed list:** a story may only use the forms in the story rules, written as shown there. Since 2026-11-24 every finding has a weight (`docs/DEVELOPERS.md` "The story check" in the main app): code in the wrong place (`<<script>>`, `<<run>>`, `<script>`, `on…` attributes), the engine's internals (`State`, `Engine`, `Config`, `setup`, `window`, `document`) and anything that loads from or leads outside the story refuse the submit; other code - the Story JavaScript, unlisted commands, anything the reading can't follow - and what the engine can't play yet let the story be handed in, but it waits: Approve refuses it until a reviewer changes it.
- **No nesting inside tags:** a command's `<< >>` and an HTML tag's `< >` never contain another command or HTML tag. The one exception is a `[[link]]` inside `<<button>>`, `<<link>>` and `<<area>>`. `[[ ]]` links draw the lines between scenes in the editor, so authors should use them for every way out of a scene. Commands go between an opening and a closing tag instead:
  ```
  <<button [[Take the sword|Cave]]>><<set $hasSword to true>><</button>>
  <<area 0.10 0.20 0.30 0.40 [[Gate]]>>
  <<for _i, _c range $char>><<if _c.equipment.includes("rope")>><<set _hasRope to true>><</if>><</for>>
  ```
- **Checked without running:** the checker reads every scene and every branch. Code can be put together from pieces of text across several scenes, or hidden in a branch only some players or dates reach, so playing a story during review can't find it. The checker accepts only what it can read as one of the listed forms.
- **Unique choice texts:** the player's click or pick comes back as its text, so every text a player can pick appears once in a scene: link and button texts, the `<label>` text each radio button and checkbox sits in, and the options of drop-downs and cycles, also across lists. Since 2026-12-06 the same text may stand in different branches of one `<<if>>` or `<<switch>>`: random numbers are seeded per run, so the scene shown again for the click takes the branch the player saw (see "Random numbers in a story"). Choices don't go inside `<<for>>`.
- **The whole story, not only scenes:** the story's name, its tags, its story data (each field of the kind the editor sends, checked first) and the special scenes and tags from the table above.
- **Tested against SugarCube itself (2026-11-21):** 126 crafted stories, each put through the story check and then played in the bundled SugarCube under jsdom, with every link, button, hotspot and choice clicked. That found two gaps, the `stylesheet` tag and the story name, both closed the same day. Afterwards all 64 stories whose code really runs in SugarCube were refused, and none of the accepted ones ran code. This should become a permanent test, so every rule change is checked against the real SugarCube.
- **Printed values stay text (planned):** the runtime will show every printed variable (`<<print>>` and a plain `$name`) as plain text, so a name or a stored text can never become a command. Stock SugarCube doesn't do this. Character names are already restricted to plain Latin letters (`backend/character_names.py`).

## The editor

### Built-in story formats only

A story format's code runs on the app's address with the viewer's login (its editor extensions and `hydrate`). The editor therefore has only Paperthin (Proof) and SugarCube 2.37.3 (`platformStoryFormat` in `src/store/story-formats/defaults.ts`); the Add story format button is gone and formats added earlier are dropped when the editor loads. A story only names its format: the story check accepts exactly SugarCube 2.37.3, and review copies always use the built-in one.

### Publishing a story

`src/util/publish.ts` turns a story into SugarCube's page: every scene, name and tag escaped, image file names rewritten to bucket URLs (`src/util/twine-images.ts`), and the Wudlands runtime added (`src/util/wudlands-runtime.ts`: the `<<area>>` hotspot command, the `<<check>>` skill check, `<<loot>>`, the sidebar stowed, the stylesheet layers around the author's stylesheet). The engine builds its pages with the same code. A check (2026-12-29) draws one `.wud-check`: the mark of who takes it, its button with the level, which does nothing in SugarCube, and only in the editor's own Test, Run here and Play (`editorChecks`, `EDITOR_CHECKS_SCRIPT` after the runtime) [✓] and [✗] leading to its success and failure scenes. The engine never publishes with `editorChecks`, and its cleaning drops `.wud-check-author` and offers a check's button as no choice (`engine/src/clean.js`, `engine/test/checks.test.js`) until it reports checks to the control layer, which rolls them (`ARCHITECTURE.md` "Skill checks"). An archive (Library > Archive) holds each story without the runtime and the layers, and importing a published file takes them off again (`unwrapWudlandsScript`, `unwrapWudlandsStylesheet` in `src/util/import.ts`): a story keeps only what its author wrote, or its next submission would be refused for the platform's own CSS.

### Sealed frame for every story run

The editor's buttons that run a story are **Test** (from the start scene), **Run here** (Twine's "test from here", from the selected scene), **Play** (without debug) and **Proof** (Paperthin, a printable text view). All four go through `replaceDom` (`src/util/replace-dom.ts`), which replaces the tab's page with one frame:

- `sandbox="allow-scripts"`, without `allow-same-origin`: the story runs with an empty origin of its own. No login cookie, no API as the viewer, no access to the editor's page or its stored stories, and it can't move the tab elsewhere.
- **No dialogs:** without `allow-modals`, story code can't put `alert`, `confirm` or `prompt` boxes over the app's address. SugarCube's own error alerts appear as a box inside the page (`DIALOG_SHIM`).
- **Nothing goes out:** a Content-Security-Policy is the first thing in the frame's head (`SEALED_FRAME_CSP`): no fetch, XHR, beacon or WebSocket, no forms, no fonts or styles from an address, images only from the story image bucket. Inline scripts and eval stay, because SugarCube is one and evaluates the story's expressions.
- **In-memory storage:** the frame has no browser storage and SugarCube won't start without it, so a small script gives it stores in memory; the story's own saves last as long as the tab.
- **The same for everyone:** authors and reviewers, the author's own story, an imported one, a review copy. Nobody has to judge whether a story is safe to run.
- **Tested in Chromium (2026-11-21)** with a SugarCube story whose own JavaScript tried every way out: nothing reached an outside server and no dialog appeared; with the previous settings five requests arrived and all three dialogs showed. A frame can still load another page into itself; CSP has no rule for that.
- **Chrome's device toolbar draws it at half size** (found 2026-12-28, Chrome 159): in Toggle device toolbar, whatever the device, the story shows small in the upper left corner, with scrollbars of its own, though the frame fills the page (measured: frame and page both 474×612 at DPR 2). Only Responsive with the zoom at 100% (not Fit to window) and DPR 1 draws it right. Chrome draws the sandboxed frame, which it runs in a process of its own, at the wrong scale; a plain resize and real phones are right, and headless Chromium doesn't show it. Test phone widths that way. Not worked around: sharing the editor's origin would undo the seal. Quest 6's Phone Width step tells writers the same.

### Test party in the editor

When a story has a `TestCharacters` scene, Test, Run here and Play (and the desktop app's play and test) first send it with `StoryInit` to `POST /api/auth/twine-test-party` (`src/util/test-party.ts`, `withTestParty` in `src/store/use-publishing.ts`). The server runs the submit's own party check (`backend/test_characters.py`), with no login and nothing stored, and answers either the problems (the editor shows them as a list, `PublishErrorMessage`, and doesn't start) or the party as a story reads `$char`: an `id` per character (`test1`...), `name`, every Legend value, equipment with every lower tier and its family id, and the Legend pairs. Validation lives only on the server, so the editor and the submit can't disagree; the cost is that Test needs a connection while a story has the scene.

`publishStory` (`party` option) then leaves the `TestCharacters` scene out (starting from it is refused) and adds `testPartyScript` after the author's Story JavaScript. At every `:passageinit` it gives `$char` and `$lead` fresh copies, as `engine/src/play.js` does: the party of the moment shown before, plus the Legend changes made since in `$char` and `$lead` (summed per character id, each pair one scale, 0-100; no growth slowing, echoes or story points - those are the server's). SugarCube fires `:passageinit` before it adds the new moment to the history, so each moment keeps the party it was shown with and going back restores it with no state of its own. A story without the scene plays as before, without `$char`.

### Review copies

A reviewer opens a submission from the review page (`/twine/#/review/{owner}/{storyId}`, loaded through `GET /api/auth/twine-reviews/{owner}/{storyId}/story`, reviewers only). The editor keeps it as a local review copy (`src/util/review-copies.ts`, `src/routes/review-load/`):

- a new story id and new scene ids, so an author reviewing their own story keeps their working copy; the name gets "Review:" in front
- the built-in SugarCube, whatever the submission names, and the submission's `review`-stage images; its Image Manager lists, adds, replaces and deletes those (`/api/auth/twine-reviews/{owner}/{storyId}/images`, 2026-12-21), always in the author's folder. They change only the submission, never the author's working images
- never synced to the cloud, submitted, duplicated or put into an archive; the review bar offers **Save review** instead of Submit, also during the author's 7 days (2026-12-21); over another reviewer's scenes it asks first. Beside it **Play on server** opens a test run of the version saved on the server, not of unsaved edits, when that has a test party (`hasTestParty` in the copy and in each Save review's answer; 2026-12-27). Its id starts with `review-` (`newReviewCopyId`), so this holds without its mark too, and the server refuses such an id. The marks are shared by all editor tabs: a tab reads them again before it changes one. A copy whose mark is lost doesn't run and says to open it again; opening any review removes it
- the submission's `TestCharacters` scene comes back as it was written: text, tags, place and size, which the app stores beside the checked party (`testCharactersScene`, 2026-12-19), so Save review stores it again. A submission without one gets none: a story is valid without it, and the copy never adds one
- **today's check:** the answer carries `checkProblems`. A submission was stored as it was submitted, possibly before a rule existed, so its code may be anything. While there are problems, Test, Run here, Play and Publish to File refuse the copy (`refuseUncheckedReviewCopy` in `src/store/use-publishing.ts`), and the review bar lists them, until a Save review passes the check on the server. A copy without a check result (opened before this existed) counts as unchecked. Proof still works.

**The author's side** (2026-12-21): the submit bar says which scenes and images reviewers changed and offers **Load their version**, for a live story **Load live version** (`src/components/submit-review/use-load-version.ts`, `src/util/platform-version.ts`). Loading asks, then overwrites the story's scenes, stylesheet, JavaScript and images, never its name; no copy of the author's own is kept. A submit that would replace a reviewer's change asks first. **Back from the Library** (2026-12-27): the author's own cards (waiting or live) open `/twine/#/mine/{storyId}` (`src/routes/mine-load`). It opens the story if the editor has it. If their cloud has it, it waits for the start-up merge and never makes a second copy. If it is gone from both, it brings back the platform's version under its own id and IFID, pictures first (`restored-story.ts`). Since 2026-12-27 the bar also says where a submission stands, from `graceEnds`: "Waiting for review · 5 days left" with **Submit again**, also right after a submit; after the 7 days that it waits for the reviewers, with no Submit.

### Cloud sync

The editor keeps stories in the browser's localStorage, which is limited (about 5 MB, cleared with browser data, evicted by Safari after 7 days without use, not shared between devices). The database copy is the safety net and gives access from other devices.

- **Collection:** `twine_stories`, one document per story, keyed by `(address, storyId)`, with `name`, `ifid`, `storyData` (format, start passage, stylesheet, script, tags, tag colours, zoom) and `passages` (`id`, `name`, `text`, `tags`, position and size).
- **Endpoints**, all requiring wallet login:

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/auth/me/twine-stories` | List the author's stories |
| `GET` | `/api/auth/me/twine-stories/{storyId}` | One story with its scenes |
| `PUT` | `/api/auth/me/twine-stories/{storyId}` | Create or update (upsert) |
| `DELETE` | `/api/auth/me/twine-stories/{storyId}` | Delete |
| `POST` | `/api/auth/me/twine-stories/whose` | Which of these ids are the caller's, which only another account's |

- **Sync:** edits save to localStorage at once and to the database 10 seconds after the last change (`DEBOUNCE_MS` in `src/store/persistence/cloud-sync/cloud-sync-context.tsx`). On load, cloud and local copies are merged by `lastUpdate`. Review copies are skipped. A cloud story whose name another story here has comes in under a free name.
- **Each account sees and saves only its own stories** (2026-12-21, `src/util/story-owners.ts`). All accounts that use a browser share its localStorage; until then every login got all its stories and saved them as its own.
  - A note per story (`wudlands-story-owners`) says whose it is. `StateLoader` loads only the logged-in account's; the others stay in localStorage until their account logs in again. Stories without a note are sorted at a login by `whose`; those nobody has go to that account.
  - **Without a login:** a login that ran out keeps showing the account shown last (`wudlands-editor-account`), and what changes is saved at its next login. The site's Log out removes that key (`app/lib/editorAccount.ts`): then only stories written without a login are shown.
  - **A login or logout in any tab** reloads the editor (`watchAccount`, the `storage` event). Every request for own stories names the account shown (`X-Wudlands-Account`, `accountHeaders`), and the server answers 412 when another one is logged in (`get_editor_address` in `backend/routes/deps.py`).
  - **The server** refuses to save a story another account has as a working copy, a submission or a live story (409), and gives nobody its working pictures (403): `_whose_stories` in `backend/routes/stories.py`, `tests/test_story_accounts.py`.
  - **A full browser** (about 5 MB for the whole site): other accounts' stories that the database has unchanged make room (`local-storage/stories/free-space.ts`) and load again at their login.
  - To move a story to another account: Publish to File, then Import there; its images are uploaded again.
- **Key files:** `src/store/persistence/cloud-sync/` (`cloud-api.ts`, `cloud-sync-context.tsx`, `use-queue-story-sync.ts`, `cloud-sync-badge.tsx`).

### Special scenes and story data

- **Story data:** the editor stores the name, the IFID and the story data as fields of the story document. No `StoryData` or `StoryTitle` passage is parsed on the server.
- **Allowed special scenes:** `StoryInit` (story setup, no character data), `Retreat` and `LastResort` (required by the story check), and `TestCharacters` (the test party: up to 4 characters as JSON, checked like real ones by `backend/test_characters.py` and stored apart from the scenes on submit; it never reaches a real adventure).
- **Story Stylesheet:** allowed and checked (no `url(`, `@import`, `@font-face`, `!important`, backslashes, `<`…). Styles go only there.
- **Story JavaScript:** must be empty.
- **Refused:** every other special scene from the table above, and the scene tags `init`, `widget`, `script`, `stylesheet`, `Twine.audio`, `Twine.video`, `Twine.vtt` and `Twine.image`.

## The engine (Node.js + jsdom)

Players never get the story's other scenes, its variables or the engine: the real SugarCube runs on the server, one click at a time, and the player receives only the finished scene. Which engine service runs which story, and what the control layer decides around each click, is in `ARCHITECTURE.md`.

### Why jsdom

A headless browser was dropped for its memory use; a Python reimplementation of the commands was dropped because authors test with SugarCube, so the server has to run SugarCube too. Measured on 2026-11-19 on a laptop, with the button test story (`myFirstStory`) and TW-tut-04:

| | SugarCube in jsdom | Headless Chromium |
|---|---|---|
| Memory with 1 story open | 88 MB | 336 MB |
| Each extra open story | about 4 MB | about 26 MB |
| CPU per click | about 0.19 s | not measured |

- **Same output as the browser:** two scenes from Twine-style browser play and from the engine's HTML plus the story CSS were pixel-identical, with the same clickable elements.
- **Every link form worked:** `[[links]]`, `<<area>>` hotspots, both `<<button>>` forms, `<<link>>`, a button that sets a variable, and radio buttons.
- **Three shims needed** (the last two found 2026-11-21): a fixed viewport width, because jsdom has no layout and SugarCube waits forever for a window width; Web Storage, because jsdom has none without a page address and SugarCube stops with "All usable storage APIs are missing" (the engine gives it in-memory storage, like the editor's sealed frame); and an empty `window.scroll`, which jsdom doesn't implement.
- **Memory creep:** over 300 clicks the engine's JavaScript memory stayed flat, but the process grew to about 250 MB. No longer a concern: every click gets a fresh worker (see "What story code could do in the engine").

### Building the page

From the pinned scenes - for a live story already pasted: widgets, `<<include>>`, `PassageHeader` and `PassageFooter` written in where they are used, as the story check read them (the app's `backend/story_paste.py`), so the engine never needs a story's widgets - with the editor's own publish code (`src/util/publish.ts`, bundled for Node) and the same `format.js`, so the page is the one the author tested, plus the platform's runtime. Workers cache built pages per snapshot id. There are no `.twee` files on the server and no Twee parser.

### One click

- **Starting a story** (also a side story pushed onto the stack): build the page, let SugarCube run `StoryInit`, set `$char` and `$lead`, render the start scene and return it with the saved state and the start scene's Legend changes.
- **Each step:** restore SugarCube from the saved state, the way a browser reload does, then put the variables back as the player had them. The saved state has three parts (`engine/src/play.js`): SugarCube's own session entry, which holds the scene as it began and lets SugarCube show it again (only the startup code runs besides, the runtime and `StoryInit`), the story variables as they were at the end of the last call, and how many seeded random numbers were drawn by then (see "Random numbers in a story"). Those are put back into SugarCube's own objects after the scene is shown again, so a loop's `_c` keeps pointing at its character. That matters because SugarCube saves only when the story moves to a new scene: a button that stays in the scene (`<<link "Drink">><<set $water -= 1>><</link>>`) changes only the variables, and the next click must see the change, as in a browser. Then apply the picks by their texts (radio buttons, checkboxes, drop-downs, cycles), click the chosen element (its commands and setters run, and SugarCube moves to the next scene, which gets the fresh character data), clean and number the new scene, and return it with the new state, `$isEnding` and each character's Legend changes. SugarCube keeps one history step (`Config.history.maxStates = 1`), so the saved state stays a few hundred bytes (434 after many steps in the tests), and `visited()` still counts every visit.
- **Resuming a parked story** after a side story or fight is a normal step: the control layer writes the result variables into the parked state and sends the remembered click.
- **A skill check at a click** is reported to the control layer without moving on; it rolls, and the engine then enters the success or the failure scene.
- **Moving to `Retreat` or `LastResort`** is a move the control layer asks for; the browser can't.
- **One story per page, always:** side stories are separate frames on the control layer's stack, never scenes injected into another story's page or variables.
- **Same result on retry:** the same state and the same click give the same scene, random numbers included (seeded since 2026-12-06), so a click sent again after a failure can't roll again (`engine/test/play.test.js`).

### Random numbers in a story

Stories may use `random(min, max)` and `either(a, b, ...)` (the story rules), at a click (between a link's or button's tags: the main use, such as sending the player to a random scene from a selection, or which way the current carries the boat) or while a scene is shown (in the scene's own text, such as `<<set $guard to either("asleep", "awake")>>` followed by `<<switch $guard>>`). Skill checks such as a jump or a climb are rolled by the control layer instead (a check command, see `ARCHITECTURE.md` "Skill checks").

**Seeded since 2026-12-06.** The engine turns on SugarCube's seeded random numbers (`State.prng.init` in the engine's lines in the page, `engine/src/hooks.js`), with a seed from Node's `crypto` made for each run on `/start` and taken back out of the page at once. SugarCube keeps the seed in the state it saves and, for the scene, how many numbers were drawn before it began; the engine keeps how many were drawn by the end of each call. So:

- **A scene shown again for a click draws the same numbers** as when the player saw it: the same text, the same choices, and the same branch of an `<<if>>`. Before, a fresh draw could show "awake" where the player saw "asleep": the clicked label could be gone (the click refused), or the same text in the other branch could run a choice the player never saw. That is what lets the story check accept the same text in branches that exclude each other.
- **A click that stays in the scene draws new numbers each time:** after showing the scene again, the engine moves the generator on to the count it saved, so a second click of "Roll" doesn't repeat the first one's numbers.
- **The same state and the same click always give the same result.** A click sent again after a failure (a crash, an engine time-out) lands where it would have the first time: nobody can roll again by retrying. Each run gets its own seed, so two runs of the same story differ.
- **The seed stays with the server and the engine:** it is part of the opaque saved state the control layer keeps, never sent to the browser. Story code could read it only through `State`, a system name the story check refuses.
- Before (decided 2026-11-21, now replaced): a number drawn in a scene's own text was drawn again whenever the engine showed the scene again, so randomness that decides the way on had to sit in the button. Engine version 2 can't restore a state saved by version 1 (it has no seed).

The control layer's own rolls (side stories, skill checks, fights) are separate: drawn fresh by the server, never repeated (`ARCHITECTURE.md`).

### Characters inside SugarCube

- **`$char` and `$lead` are data,** set by the engine from what the control layer sends, fresh for every new scene. Stories read them and change only their Legend values; anything else written into them is lost at the next scene. They are never written into `StoryInit`, which would make player-typed names part of the story's code. Their values and how stories may use them are in the story rules ("Characters").
- **Still to align:** `adventures._character_var` sends `id`, `firstName`, `lastName`, `gender`, `race`, `raceGroup`, `birthsign`, `vitalStatus`, the maximum attributes (`attr`) and `classes`. The story rules need `name`, `might` and the other attributes as current values with injuries (`attrNow`), `prof1`–`prof3`, `equipment` and the 20 Legend values with the fade worked out (`legend.decayed`).
- **Equipment:** item ids with their tier, each listed with every lower tier and its family id too: a tier-3 candle is `candle_3`, `candle_2`, `candle_1` and `candle`, so `.includes("candle_2")` means "a candle of tier 2 or better" and `.includes("candle")` "any candle". The submit check accepts both kinds of id (`story_rules.EQUIPMENT_IDS`); a family id never ends in `_<digit>`, so the two never collide.
- **Legend changes** (`$lead.mercy += 2`, `$char[1].mercy`, `_c.mercy` in a `range $char` loop) are reported by character and name; Python applies them by its rules, so the result can differ from the editor's Test, which only adds on each pair's scale.
- **Counting each change once:** a restored scene runs its commands again, and their changes were already counted. So the engine re-shows the current scene with the character data it was first shown with (then the choices the player saw match too) and counts only what follows: the clicked element's commands, then the new scene's own.

### Cleaning the output

The player sees the visible text and labels, nothing behind them: no scripts, no event attributes, no `data-passage` or other link targets, no setters, no check names or difficulties. Clickable elements keep their classes, so the story stylesheet still applies (a hotspot keeps a class of the writer's own beside `wud-hotspot`, `<<area … [[Gate]] "glow">>`; table cells keep `colspan` and `rowspan`; `details` and `summary` stay, since 2026-12-28), and the player's click comes back as the choice's label (`ARCHITECTURE.md` "What the player receives"). Watch the platform's own runtime too: `<<area>>` hotspots get a `title` and an `aria-label` that name the destination scene when the link has no text of its own; the cleaning removes them, and the server gives hotspots a neutral handle. The control layer cleans the output again and doesn't trust the reported changes.

The app's tale page shows the cleaned scene in a frame that runs no script at all (the app's `app/tale/sceneFrame.ts`), styled as Play shows a story: SugarCube's own scene styles, then the two layers of `src/util/wudlands-runtime.ts` around the story's stylesheet. The app keeps a generated copy of those styles (`scripts/generate_tale_frame_css.mjs`), and its test `tests/test_tale_frame_css.py` fails until the copy is made again: change a layer here, then run the script there. The page relies on the cleaned scene as the engine sends it: `data-choice` and `data-input` places, radio buttons grouped by `data-input` (their names are gone), cycles as `a.macro-cycle`, and SugarCube's `passage-in` class, which the page takes off.

### What story code could do in the engine

In the 2026-11-19 tests a single `<<set>>` line reached the Node.js process outside jsdom. From there it ran a shell command, read a file, read all environment variables and sent a network request. It also replaced a function shared by every page in the process: on the next click in that process, for a different story and player, the scene came back with an extra link, and that player's scene and variables were sent to an outside server.

jsdom's script settings can't prevent this: with scripts off SugarCube never starts, with `runScripts: "outside-only"` a plain `<<set>>` in `StoryInit` still reached the server process, and SugarCube runs the story's commands as JavaScript inside the same page. So:

1. **The story check** keeps code out (see above), and review comes before any live play.
2. **The engine service has nothing to steal:** no secrets, a service account without permissions, no outbound network and no name lookups (enforced by the platform: a private network without a route out, a firewall rule denying everything, and a DNS policy that answers no lookup, since a lookup of `<data>.attacker.example` alone could carry data out; `engine/src/egress-check.js` checks all of it after every deploy), reachable only from the backend (`ARCHITECTURE.md`).
3. **Node's permission model:** no child processes and no file access beyond its own files (in the test it blocked the shell command and the file read). It can't block the network, hence the platform rule.
4. **jsdom settings:** `runScripts: "dangerously"`, because SugarCube itself is a script; `resources` off, so the page fetches nothing.
5. **Limits:** a time limit per click and a memory limit.
   - **The time limit** (decided 2026-12-18) is 3 seconds of the worker's own CPU time (`worker.cpuUsage()`, checked every 100 ms), which a busy instance doesn't stretch, and 10 seconds in all as a backstop for a call that waits without using CPU.
   - Before, it was 2 seconds of wall time; on a busy instance that ended calls of a small story (ARCHITECTURE.md "Capacity").
6. **One worker per run** (decided 2026-12-17, on both engines; a fresh worker for every click from 2026-12-06): the clicks of one story in one run share a worker, kept between them, so a story can spoil only the rest of its own run - never another player's, another run's or another story's. The worker is named by the control layer's opaque `run` token with the snapshot id, every click restores the state the control layer sends, and a kept worker is ended when it has been idle for 2 minutes, when it keeps using CPU while idle (busy more than 20% of the time in three one-second checks in a row: story code that got out of its page could otherwise burn the instance's CPU between clicks; tested with a story that burns and one stuck in an endless loop, `engine/test/pool.test.js`; a single spike is housekeeping), after a call that didn't end well and after 300 calls; at most `KEPT_MAX` are kept. **The memory guard** (2026-12-18): when the process holds more than `MEMORY_GUARD_MB` in all (1,400 MB of a 2 GiB instance), the least recently used idle kept worker is ended, one at a time, the next once the last has exited (logged as `ended: memory` with `rssMb`). A kept worker holds about 70 MB with a small story and about 100 MB with one at the 512 KB limit (measured on a laptop: 20 of the big story's workers held 2,120 MB, more than an instance has); with the guard the engine held at most 1,470 MB, keeping 16 or 11 workers. Workers are worker threads (`engine/src/pool.js`), each its own JavaScript world (a V8 isolate), so story code in one can't reach another's pages or players; the whole process, workers included, runs under Node's permission model, which holds in worker threads too (checked in Node 22.22: reading files outside the engine, writing files and starting programs are refused there, `engine/test/server.test.js`). A worker over the time limit is ended (`time_limit`); one that runs out of its memory (256 MB) dies (`story_error`).

**Shared workers are gone** (2026-12-06). Until then `engine-live` let one worker play many clicks of reviewed stories, an accepted risk (2026-11-19): a harmful story that got past the story check and review could, until its worker restarted, change other stories' scenes in that worker (for example add a fake "reconnect your wallet" message), read their text and players' variables, push their players into `LastResort`, and report false results. A fresh worker per click closed that for about 0.35 s more CPU per click (laptop; about 0.9 s on Cloud Run, measured 2026-12-17); one worker per run keeps it closed between runs and stories for a quarter of that cost (`ARCHITECTURE.md` "Engines"). What remains: the workers of one moment are threads of one process, which Node doesn't treat as a wall against harmful code; the wall between the two Cloud Run services keeps unreviewed stories (`engine-test`) away from the machines that serve players.

### The engine's API (draft, 2026-11-22)

Internal HTTP with JSON, called only by `serverless-wudlands` (Google ID token, `run.invoker`). The engine keeps nothing between calls except its cache of built story pages: everything else comes with each call and goes back in the answer, and the control layer stores it in the frame. Every call has a time limit: 3 seconds of its own CPU time, 10 seconds in all.

| Call | When |
|---|---|
| `POST /start` | A story begins in a new frame: the run's main story, a side story pushed onto the stack, a test run |
| `POST /step` | The player clicked a story choice in the top frame |
| `POST /move` | The control layer sends the frame to a scene itself: `Retreat`, `LastResort`, or a skill check's success or failure scene |

**Request** (one shape for all three; each call uses the fields it needs):

```json
{
  "snapshot": { "id": "author:storyId:hash", "story": null },
  "frame":    { "state": "…", "engineVersion": "1" },
  "party": {
    "shown":    [ { "id": "c1", "name": "Alrik", "might": 7, "mercy": 12 } ],
    "now":      [ { "id": "c1", "name": "Alrik", "might": 6, "mercy": 12 } ],
    "leadId":   "c1",
    "pickedId": "c1"
  },
  "keep":    { "metHermit": true },
  "results": { "sideResult": "fled" },
  "choice":  { "label": "Climb the cliff" },
  "picks":   [ "North", "Move carefully", "Sword" ],
  "move":    { "to": "Retreat" },
  "run":     "Rk3x9-QwZ_0a"
}
```

- **`snapshot`:** the pinned story's id. `story` (its scenes and story data) comes only after the engine answered `unknown_snapshot`; the engine then builds the page and caches it per id.
- **`frame.state`:** SugarCube's saved state exactly as the engine last returned it, opaque to the control layer; `null` on `/start`. `frame.engineVersion`: the engine version that saved it.
- **`party.shown`:** `$char` as it was when the current scene was first shown (the control layer kept it from the last call's `party.now`). The engine re-shows the scene with it, so the scene renders as the player saw it and its changes aren't counted twice. **`party.now`:** fresh character data for the next scene. The fields are those of "Characters inside SugarCube"; characters are named by their character id only, never by wallet address, session id or anything about other players.
- **`leadId`, `pickedId`:** who `$lead` and `$picked` are.
- **`keep`:** only on `/start`: the `$keep_` values from the lead's story memory, set after `StoryInit`.
- **`results`:** only when a parked frame resumes after a pop: variables written into its state before the remembered click is applied (such as the side story's outcome).
- **`choice`:** only on `/step`: `{"label": "…"}` for a link or button, `{"handle": "h1"}` for a hotspot (handles come with the previous answer).
- **`picks`:** only on `/step`: the texts the player picked, that is the label of each selected radio button and ticked checkbox and the chosen option of each drop-down and cycle. Every text a player can pick appears once in its scene (story check), so the text alone says which input it belongs to. A radio group or list without a pick keeps the value the story gave it; an unticked checkbox isn't listed.
- **`run`:** an opaque token the control layer makes for one story frame of one run (8 to 100 letters, digits, `-` or `_`; never a session id, wallet or anything about a player) and sends with every call of that frame. The engine keeps the frame's worker under it and the snapshot id. Without it a call gets a fresh worker, ended afterwards.
- **`move.to`:** only on `/move`: `Retreat`, `LastResort`, or one of the two scenes of the check the previous answer reported.

**Answer:**

```json
{
  "status": "ok",
  "engineVersion": "1",
  "scene":   { "name": "CliffTop", "tags": ["camp"] },
  "html":    "<div class=\"passage\">… <button data-choice=\"0\">Follow the rope up</button> …</div>",
  "choices": [ { "label": "Follow the rope up" }, { "handle": "h1" } ],
  "inputs":  [
    { "kind": "radio",    "labels": ["North", "South"], "picked": "North" },
    { "kind": "checkbox", "label": "Move carefully",    "checked": false },
    { "kind": "listbox",  "options": ["Sword", "Bow"],  "picked": "Sword" }
  ],
  "checks":  [ { "label": "Climb the cliff" } ],
  "state":        "…",
  "ending":       null,
  "allowRunAway": true,
  "legend":   { "c1": { "mercy": 3 } },
  "keep":     { "metHermit": true },
  "requests": []
}
```

- **`scene`:** for the control layer only, never sent to the browser: the scene's name (for the step check, the side-story chance, the stored last scene) and its tags (`camp` opens the camp).
- **`html`:** the cleaned scene (see "Cleaning the output"). Each clickable element carries `data-choice` with its place in `choices`, each input `data-input` with its place in `inputs`, each skill check's button `data-check` with its place in `checks` (and a `pick` check's name `data-check-who`), and nothing else behind them. A check's mark stays as an empty `span.wud-check-mark-lead` or `-party` (the cleaning drops its `<svg>`); the app's tale page draws the mark into it. Image names stay as the story wrote them; the control layer rewrites them to the bucket URLs of the story's stage (`review` for test runs, `served` for live stories), because it knows which one applies. No platform buttons (Retreat, Leave, Settings, `<<pick_member>>` buttons): the control layer sends those next to the scene (`ARCHITECTURE.md` "What the player receives").
- **`choices`:** in the order they appear: links and buttons by their text, hotspots by a neutral handle numbered per scene.
- **`inputs`:** every radio group, checkbox, drop-down and cycle with what is picked now, so the play screen can show it and send picks back.
- **`checks`:** the skill checks (`<<check>>`) the scene shows, by their button's text without the level (2026-12-29). Only which ones the player can see (one inside `<<if>>` may be hidden): the control layer takes the skill, the level, who takes it and the two scenes from the story check's reading of the pinned story (the step graph's `checks`), never from the engine. A check's button is no choice (`/step` refuses it as `label_gone`): the control layer rolls the click and calls `/move` to the scene it decided, with the party as the roll left it.
- **`loots`:** the loot (`<<loot place level>>`) the scene shows, each `{place, level}` (2026-12-31). The command leaves an empty `span.wud-loot`, which the cleaning takes out with the line it stood on; only the editor's own Test, Run here and Play write the place and level on it. The engine says so each time the scene is shown: that it gives once per run, what it gives and whether a story may ask for it at all are the control layer's (the step graph's `loots`, the app's `backend/loot.py`).
- **`state`:** the new saved state, for the frame. At most 64 KB.
- **`ending`:** the current `$isEnding` when it is text (`"success:dragon_slain"`, `"failure"`, `"lastresort"`; see the app's `docs/STORY-RULES.md` "Endings"), else `null`. The engine passes it on unchecked: the control layer ends the run only on a dead end of the step graph whose value the story check accepted.
- **`allowRunAway`:** the current `$meta_allowRunAway`, for Leave and Retreat. The engine sets it back to true as each scene starts (`hooks.js`), so a scene's `false` holds only for that scene; the submit check refuses two such scenes in a row.
- **`legend`:** per character id, the Legend changes written by the clicked element's commands and by the new scene's own text (never the re-shown scene's). Python applies them by the Legend rules and the story's points.
- **`keep`:** the `$keep_` values this call changed. The control layer writes them to every member's story memory once the step is saved.
- **`requests`:** what the story asked the control layer for, empty for now. Planned: `<<pick_member>>`, fights, consequence tags, `<<forage>>`. Skill checks don't come this way (2026-12-29, replacing the planned `check` request and status): see `checks`.

**Other answers:**

| `status` | Meaning | What the control layer does |
|---|---|---|
| `unknown_snapshot` | The engine has no page for this id | Calls again with `snapshot.story` |
| `refused` | The label or handle isn't in the re-shown scene (`reason: "label_gone"`); the answer carries that scene as it is now | Shows that scene; nothing ran |
| `story_error` | SugarCube reported an error (the message is for reviewers and logs, never for the player) | Moves the frame to `LastResort` |
| `time_limit` | The call used more than 3 seconds of its own CPU time, or took more than 10 seconds in all | Moves the frame to `LastResort` |
| `too_large` | The state is over 64 KB or the HTML over 256 KB | Moves the frame to `LastResort` |
| `version_mismatch` | This engine can't restore a state saved by `frame.engineVersion` | Moves the frame to `LastResort`, which gives the run back (decided 2026-11-22) |

**Rules:**

- **The engine calculates, the control layer decides.** Everything in an answer is checked again (`ARCHITECTURE.md` "Every click"): the new scene must be one the clicked choice can lead to (the step graph), Legend changes stay within the rules and the story's points, the HTML is cleaned again, sizes are limited.
- **The engine version** is part of the image and changes only when the runtime or SugarCube changes so that older saved states can't be restored. Each frame keeps the version that saved it.
- **The same call gives the same answer,** random numbers included: they are seeded per run (see "Random numbers in a story").

### Engine service layout

In this repository, next to the editor code it reuses (decided 2026-11-22: `engine/` for now). `cd engine && npm test` builds and runs the tests; the image is built from this folder with `docker build -f engine/Dockerfile .`.

```
engine/
├── package.json         jsdom and lodash pinned; npm test, npm start
├── build.js             translates src/util/publish.ts and wudlands-runtime.ts (TypeScript) and copies
│                        the built-in SugarCube format.js into build/, with stand-ins for i18n and image names
├── src/
│   ├── server.js        internal HTTP API: /start, /step, /move, /health; request checks; pages cached per snapshot id
│   ├── pool.js          worker threads: one per run, kept between its clicks (per-run; the single-use and
│   │                    shared modes stay, unused), time limit (3 s CPU, 10 s in all), memory limit (256 MB),
│   │                    memory guard (idle kept workers ended past 1,400 MB in all)
│   ├── worker.js        one worker: plays calls
│   ├── play.js          one call: restore, put variables back, picks, click, party in, count Legend and $keep_ changes
│   ├── page.js          builds the story page with the editor's publish code; a story's own Story JavaScript is never used
│   ├── hooks.js         the engine's lines in the page: one history step, scene events to the engine
│   ├── clean.js         choices, inputs and the cleaned HTML
│   ├── shims.js         viewport width, window.scroll, alert, no fetch/XMLHttpRequest/WebSocket
│   ├── legend-names.js  the 20 Legend names (checked against backend/legend.py by the app's tests)
│   ├── version.js       the engine version saved with every state
│   └── egress-check.js  run as the Cloud Run job engine-egress-check after every deploy: tries to reach
│                        the internet and to look up names with the engines' network settings, and succeeds
│                        only when nothing answers (any answer to a lookup counts as getting out)
├── test/                the calls, the worker modes, the HTTP API, the permission model, and every Accepted
│                        example of the story rules played in SugarCube
├── Dockerfile           Node only, no secrets; runs with --permission --allow-fs-read=/app/engine --allow-worker
└── Dockerfile.dockerignore   only the engine and the three editor files go into the image (the same list is the
                         repository's .dockerignore, for Docker builders without BuildKit)
```

**Measured 2026-11-22** on a laptop, a small scene: a call takes about 175 ms in one worker (building the page in jsdom and starting SugarCube are most of it), 190 ms through shared workers, and 520 ms through single-use workers (a fresh worker each time). The image is 353 MB. **On Cloud Run** (first deploy, 2026-11-22): a step took 0.55-0.63 s on `engine-live` (2 vCPU, shared) and 1.3-1.9 s on `engine-test` (1 vCPU, single-use), because the next fresh worker loaded at the same time as the call and Cloud Run gives no CPU between requests; since then the next worker starts after the call and `engine-test` runs with CPU always on (`--no-cpu-throttling`). Every call writes one log line (`engine`, `call`, `status`, `ms`, and since 2026-12-17 `wait` (queued and waiting for the worker), `play` (the call itself), since 2026-12-18 `cpu` (the CPU time it used, what the time limit counts), and `worker` (`kept` or `fresh`); nothing about the story or players), and one line each time a kept worker is ended (`ended`: `idle`, `idleCpu` or `full`); `/health` counts them. **One worker per run, 2026-12-17,** on one laptop core (`taskset`): 5.4 clicks per second instead of 1.3 with a fresh worker per click, one player's click 0.15 s instead of 0.73 s; a kept, idle worker holds about 60 MB and uses no CPU. Still to measure: large stories.

The main app's Dockerfile stays as it is. Deploying is done from the main app with `scripts/deploy_engines.sh`: it runs `npm test`, builds and pushes the image tagged with this repository's commit (it warns about uncommitted engine changes, which the tag wouldn't match), deploys both services and checks them (`SETUP.md` "Story engines" in the main app).

## Open points

1. **Printed values as text:** the runtime change that makes `<<print>>` and a plain `$name` show values as plain text.
2. ~~**Permanent test against SugarCube**~~ (2026-11-22, `engine/test/rules.test.js`): every Accepted example plays without an error. Still to add: playing the Not accepted examples, to show what each would do in SugarCube.
3. **Quoted button forms (decided 2026-11-21: they stay):** `<<button "Go" "Cave">>` and `<<goto>>` inside buttons are how a button sends the player to a random scene, so they stay. Since 2026-11-22 the step graph (`backend/twine_graph.py`) and the submit check's structure rules add these exits from the story check's own reading of each scene (`story_rules.macro_exits`), random jumps included; the map from each label to its scenes follows when the control layer checks clicks by label (`ARCHITECTURE.md` "Every click").
4. ~~**`TestCharacters` in the editor's Test**~~ (2026-12-10, see "Test party in the editor").
5. **Editor placeholders** for the control layer's commands and results (a skill check, a fight, a side story's outcome), for example **Pass** / **Fail** buttons, so both branches can be tested in the editor, and one button per test-party member for `<<pick_member>>` (`ARCHITECTURE.md` "Picking a party member").
6. **Character values:** align `$char` with the story rules (see "Characters inside SugarCube").
