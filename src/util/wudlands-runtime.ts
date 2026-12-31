// Wudlands runtime shim, injected into every published/previewed story (see
// publish.ts). The real Wudlands engine renders scenes itself, but the Twine
// editor's Test/Debug preview plays the story through stock SugarCube, which
// has no `<<area>>` macro and would throw "macro <<area>> does not exist".
//
// This defines `<<area X Y W H [[link]] "class">>` for SugarCube so the preview
// works and shows the hotspots the author drew: each one becomes a clickable
// region overlaid on the scene image, navigating to its target passage like a
// choice. The optional class is the writer's own, for the story's stylesheet;
// the platform's rules below keep the area's place and size.
// It also defines `<<check skill level [pick|party] "text" [[success]] [[failure]]>>`
// (ARCHITECTURE.md "Skill checks"): the button players see, its level beside it
// and the mark of who takes it. Everywhere the button itself does nothing here:
// the server rolls a check. Only the editor's own Test, Run here and Play
// (EDITOR_CHECKS_SCRIPT, added by publishStory's `editorChecks`) put [✓] and [✗]
// after it, leading to the first and the second scene, so a writer can walk both
// ways without a roll; the engine never shows them (engine/src/clean.js drops them).
// And `<<loot place level>>` (ARCHITECTURE.md "Loot"): the server rolls what lies
// there and the platform shows it outside the scene, so here it leaves only an
// empty mark the engine reads and takes out; the editor's own Test, Run here and
// Play write the place and the level on it, so a writer sees where loot drops.
// It is self-contained, guards against double-registration, and never touches
// the author's own Story JavaScript.

export const WUDLANDS_RUNTIME = `
;(function () {
	// Collapse the Save/Restart UI bar to a floating toggle by default. Injected
	// here (with the matching WUDLANDS_STYLESHEET rules) so authors never add the
	// StoryScript/StoryStylesheet passages themselves.
	if (typeof Config !== 'undefined' && Config.ui) {
		Config.ui.stowBarInitially = true;
	}

	if (typeof Macro === 'undefined' || typeof $ === 'undefined') {
		return;
	}

	// Hotspots collected while a passage renders, drawn once it is on screen.
	var pending = [];
	// A class of the writer's own on an area: the story check's rule, never the
	// platform's names (the engine finds the areas by .wud-hotspot).
	var AREA_CLASS = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
	// No backslash escapes: this code sits in a template string (\\w would lose its \\).
	var PLATFORM_CLASS = /^(passage$|error-view$|wud-)/i;

	if (!Macro.has('area')) {
		Macro.add('area', {
			handler: function () {
				try {
					var a = this.args;
					var link = a[4];
					var target = '';
					var label = '';

					if (link && typeof link === 'object') {
						target = link.link || link.passage || '';
						label = link.text || target;
					} else if (link != null) {
						target = String(link);
						label = target;
					}

					var cls = typeof a[5] === 'string' ? a[5] : '';

					pending.push({
						x: Number(a[0]) || 0,
						y: Number(a[1]) || 0,
						w: Number(a[2]) || 0,
						h: Number(a[3]) || 0,
						target: target,
						label: label,
						cls: AREA_CLASS.test(cls) && !PLATFORM_CLASS.test(cls) ? cls : ''
					});
				} catch (ex) {
					/* A malformed hotspot should never break the passage. */
				}
			}
		});
	}

	$(document).on(':passagedisplay', function (ev) {
		var spots = pending;

		pending = [];

		if (!spots.length) {
			return;
		}

		var root = ev && ev.content ? ev.content : document.querySelector('.passage');

		if (!root) {
			return;
		}

		var img = root.querySelector('img');

		if (!img) {
			return;
		}

		// Only outline the regions when SugarCube is in debug mode (the editor's
		// Debug toggle publishes the story with options="debug"). In a real
		// playthrough the hotspots stay invisible but remain clickable.
		var debug = typeof Config !== 'undefined' && Config.debug;

		var wrap = document.createElement('span');

		wrap.className = 'wud-hotspots';
		wrap.style.position = 'relative';
		wrap.style.display = 'inline-block';
		wrap.style.lineHeight = '0';
		img.parentNode.insertBefore(wrap, img);
		wrap.appendChild(img);
		img.style.display = 'block';

		spots.forEach(function (s, i) {
			var el = document.createElement('a');

			el.className = 'wud-hotspot' + (s.cls ? ' ' + s.cls : '');
			el.title = s.label || s.target;
			el.style.position = 'absolute';
			el.style.left = s.x * 100 + '%';
			el.style.top = s.y * 100 + '%';
			el.style.width = s.w * 100 + '%';
			el.style.height = s.h * 100 + '%';
			el.style.boxSizing = 'border-box';
			el.style.cursor = 'pointer';

			if (debug) {
				el.style.outline = '2px solid rgba(255, 255, 255, 0.5)';
				el.style.background = 'rgba(255, 255, 255, 0.08)';
			}

			var target = s.target;

			$(el).ariaClick({label: s.label || 'Go to ' + target}, function () {
				if (target) {
					Engine.play(target);
				}
			});

			wrap.appendChild(el);
		});
	});

	// <<check>>: one platform element, .wud-check (the story check refuses .wud-...
	// in a story's stylesheet, and WUDLANDS_STYLESHEET's rules come last).
	var SVG = 'http://www.w3.org/2000/svg';

	// The mark sits in a span of its own: the engine's cleaning drops every <svg>,
	// and the server's tale page draws the same mark into the span it keeps
	// (wud-check-mark-lead or -party; the app's app/tale/sceneFrame.ts).
	function svgMark(shapes, kind) {
		var mark = document.createElement('span');
		var svg = document.createElementNS(SVG, 'svg');

		mark.className = 'wud-check-mark wud-check-mark-' + kind;
		mark.setAttribute('aria-hidden', 'true');
		svg.setAttribute('viewBox', '0 0 24 24');
		shapes.forEach(function (shape) {
			var el = document.createElementNS(SVG, shape[0]);

			Object.keys(shape[1]).forEach(function (name) {
				el.setAttribute(name, shape[1][name]);
			});
			svg.appendChild(el);
		});
		mark.appendChild(svg);

		return mark;
	}

	// Placeholders until the platform's own pictures: a banner for the lead, three
	// heads for the party (pick shows the name of who tries instead).
	var BANNER_MARK = [['path', {d: 'M6 3v18M6 4h11l-3 4 3 4H6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2'}]];
	var HEADS_MARK = [
		['circle', {cx: '12', cy: '8', r: '3.2', fill: 'currentColor'}],
		['circle', {cx: '5', cy: '11', r: '2.6', fill: 'currentColor'}],
		['circle', {cx: '19', cy: '11', r: '2.6', fill: 'currentColor'}],
		['path', {d: 'M6 21c0-4 3-7 6-7s6 3 6 7M0 21c0-3 2-5 5-5M24 21c0-3-2-5-5-5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8'}]
	];

	function scene(link) {
		if (link && typeof link === 'object') {
			return link.link || link.passage || '';
		}

		return link == null ? '' : String(link);
	}

	function leadName() {
		try {
			var lead = State.variables.lead;

			return lead && lead.name ? String(lead.name) : 'Lead';
		} catch (ex) {
			return 'Lead';
		}
	}

	if (!Macro.has('check')) {
		Macro.add('check', {
			handler: function () {
				var a = this.args.slice();
				var who = a.length === 6 ? String(a.splice(2, 1)[0]) : '';
				var level = String(a[1] || '');
				var success = scene(a[3]);
				var failure = scene(a[4]);
				var box = document.createElement('span');

				box.className = 'wud-check';
				box.setAttribute('data-who', who === 'pick' || who === 'party' ? who : 'lead');

				if (who === 'pick') {
					var name = document.createElement('span');

					name.className = 'wud-check-who';
					name.textContent = leadName() + ' \u21c4';
					box.appendChild(name);
				} else {
					box.appendChild(who === 'party' ? svgMark(HEADS_MARK, 'party') : svgMark(BANNER_MARK, 'lead'));
				}

				var button = document.createElement('button');
				var badge = document.createElement('span');

				button.type = 'button';
				button.className = 'wud-check-button';
				button.disabled = true;
				button.appendChild(document.createTextNode(String(a[2] || '') + ' '));
				badge.className = 'wud-check-level';
				badge.textContent = level.toUpperCase();
				button.appendChild(badge);
				box.appendChild(button);

				if (window.wudEditorChecks === true) {
					var author = document.createElement('span');

					author.className = 'wud-check-author';
					[['wud-check-pass', '\u2713', 'Success', success], ['wud-check-fail', '\u2717', 'Failure', failure]].forEach(function (b) {
						var el = document.createElement('button');
						var target = b[3];

						el.type = 'button';
						el.className = b[0];
						el.textContent = b[1];
						el.title = b[2] + ': ' + target;
						$(el).ariaClick({label: b[2] + ': ' + target}, function () {
							if (target) {
								Engine.play(target);
							}
						});
						author.appendChild(el);
					});
					box.appendChild(author);
				}

				this.output.appendChild(box);
			}
		});
	}

	// <<loot>>: a mark the engine reads (engine/src/clean.js), never shown to a player.
	if (!Macro.has('loot')) {
		Macro.add('loot', {
			handler: function () {
				var mark = document.createElement('span');
				var place = String(this.args[0] || '');
				var level = String(this.args[1] || '');

				mark.className = 'wud-loot';
				mark.setAttribute('data-place', place);
				mark.setAttribute('data-level', level);

				if (window.wudEditorChecks === true) {
					mark.classList.add('wud-loot-author');
					mark.textContent = '\u2726 Loot: ' + place.split('_').join(' ') + ', ' + level;
					mark.title = 'Only you see this: players see what was found. Play on server rolls it.';
				}

				this.output.appendChild(mark);
			}
		});
	}
})();
`;

// The editor's own Test, Run here and Play (publishStory's `editorChecks`): a
// check gets [✓] and [✗] after its button, loot its place and level
// (WUDLANDS_RUNTIME's <<check>> and <<loot>>).
// Added after the runtime, so unwrapWudlandsScript takes it off with the rest.
export const EDITOR_CHECKS_SCRIPT = `
;window.wudEditorChecks = true;
`;

// Wudlands AUTHORITATIVE stylesheet — platform mechanics that must look the same
// in every story. Injected AFTER the author's stylesheet with !important (see
// publish.ts), so an author's own CSS can't break them (the app's story check
// refuses !important and .wud-... in a story's stylesheet): the Save/Restart UI bar
// collapses to a small floating toggle, the passage area uses the full width,
// the text inset follows --scene-gutter, and a picture with <<area>> hotspots
// fills its wrapper exactly, so the clickable areas stay on the picture, each
// in its place and size whatever class of its own the story styles.
// WUDLANDS_RUNTIME sets the matching Config.ui.stowBarInitially = true.
export const WUDLANDS_STYLESHEET = `
/* --- Wudlands: collapse the UI bar to a floating toggle --- */
#ui-bar.stowed { left: -17.5em !important; }

#ui-bar.stowed #ui-bar-toggle {
	position: fixed;
	top: 0.5em;
	left: 0.5em;
	z-index: 100;
	width: 2em;
	height: 2em;
	padding: 0;
	background: transparent;
	border: 1px solid #444;
	border-radius: 4px;
	color: #eee;
	text-shadow: 0 0 3px #000;
	/* Faint, so text below it still reads; full when pointed at. */
	opacity: 0.35;
}

#ui-bar.stowed #ui-bar-toggle:hover,
#ui-bar.stowed #ui-bar-toggle:focus-visible { opacity: 1; }

/* Content always uses the full viewport; the (fixed, opaque) bar overlays it
   when open, so there is no open/closed layout difference. */
#story { margin: 0 !important; }
#passages { max-width: none !important; margin: 0 !important; padding: 0 !important; }

/* Drop the empty line SugarCube inserts for the newline right after an image
   (the image is a block, so that <br> is a redundant blank line below it).
   The .wud-hotspots case covers images wrapped for <<area>> hotspots. Normal
   line breaks elsewhere are untouched. */
.passage img + br,
.passage .wud-hotspots + br { display: none !important; }

/* --- Wudlands: the text inset, and pictures over the full width --- */
/* The inset is the story's --scene-gutter (20px by default, see the defaults
   below), kept between 0 and 48px. The text gets it as side padding; pictures
   reach back over it to the edges. */
.passage {
	padding-left: clamp(0px, var(--scene-gutter), 48px) !important;
	padding-right: clamp(0px, var(--scene-gutter), 48px) !important;
}

/* A picture with <<area>> hotspots sits in .wud-hotspots, and the areas are
   placed in shares of that wrapper. So the wrapper spans the full width and the
   picture fills it exactly - no story CSS may give the picture other margins or
   another width, or the areas would slip off it. */
.passage .wud-hotspots {
	display: block !important;
	width: calc(100% + 2 * clamp(0px, var(--scene-gutter), 48px)) !important;
	max-width: none !important;
	margin: 0 calc(-1 * clamp(0px, var(--scene-gutter), 48px)) 8px !important;
}

.passage .wud-hotspots > img {
	display: block !important;
	width: 100% !important;
	max-width: none !important;
	height: auto !important;
	margin: 0 !important;
}

/* An area may carry a class of the story's own (<<area ... [[Gate]] "glow">>),
   styled in the story's stylesheet: its look is the story's, its place and size
   the platform's. Its left, top, width and height are inline (the server
   rebuilds them from the percentages), which a story's stylesheet can't beat
   without !important; these keep it from being moved, hidden or made
   unclickable another way. */
.passage .wud-hotspot {
	display: block !important;
	visibility: visible !important;
	pointer-events: auto !important;
	margin: 0 !important;
	transform: none !important;
	translate: none !important;
	rotate: none !important;
	scale: none !important;
	clip-path: none !important;
}

/* --- Wudlands: a skill check (<<check>>) ---
   The mark of who takes it, the button with its level, and in the editor's own
   Test [✓] and [✗] after it. Its look is the platform's, so a story's stylesheet
   can't hide the level or show another name. The button does nothing outside
   the server's tale page (the server rolls), so it keeps its full look while
   disabled. */
.passage .wud-check {
	display: inline-flex !important;
	align-items: center !important;
	gap: 0.4em !important;
	flex-wrap: wrap !important;
	visibility: visible !important;
	opacity: 1 !important;
	transform: none !important;
}

.passage .wud-check-mark {
	display: inline-block !important;
	width: 1.2em !important;
	height: 1.2em !important;
	color: #c0c6d0 !important;
}

.passage .wud-check-mark svg {
	display: block !important;
	width: 100% !important;
	height: 100% !important;
}

.passage .wud-check-who {
	display: inline-block !important;
	padding: 0.1em 0.6em !important;
	border: 1px solid #c0c6d0 !important;
	border-radius: 999px !important;
	color: #c0c6d0 !important;
	font-size: 0.85em !important;
}

.passage .wud-check-button[disabled] {
	opacity: 1 !important;
	cursor: default !important;
}

.passage .wud-check-level {
	display: inline-block !important;
	margin-left: 0.3em !important;
	padding: 0 0.4em !important;
	border: 1px solid currentColor !important;
	border-radius: 3px !important;
	font-size: 0.75em !important;
	letter-spacing: 0.08em !important;
	visibility: visible !important;
}

.passage .wud-check-author {
	display: inline-flex !important;
	gap: 0.25em !important;
}

.passage .wud-check-pass,
.passage .wud-check-fail {
	min-width: 2em !important;
	padding: 0.1em 0.4em !important;
	font-weight: bold !important;
}

.passage .wud-check-pass { color: #6c6 !important; }
.passage .wud-check-fail { color: #e66 !important; }

/* --- Wudlands: loot (<<loot>>), a note for the writer in the editor's own Test --- */
.passage .wud-loot-author {
	display: inline-block !important;
	padding: 0.1em 0.6em !important;
	border: 1px dashed #c0c6d0 !important;
	border-radius: 999px !important;
	color: #c0c6d0 !important;
	font-size: 0.85em !important;
}

/* A story's glow or pulse on an area stands still for players who turn motion
   down in their device's settings. */
@media (prefers-reduced-motion: reduce) {
	.passage .wud-hotspot,
	.passage .wud-hotspot::before,
	.passage .wud-hotspot::after {
		animation: none !important;
		transition: none !important;
	}
}
`;

// Wudlands OVERRIDABLE defaults — presentation/taste, not mechanics. Injected
// BEFORE the author's stylesheet with no !important (see publish.ts), so a story
// can change any of it from its own StoryStylesheet: the text inset
// (:root { --scene-gutter: 0px; }) and how plain pictures are laid out (its own
// classes, like .row img). #ui-... and .wud-... are the platform's: the story
// check refuses them in a story (the app's backend/story_rules/story.py PLATFORM_CSS).
export const WUDLANDS_DEFAULT_STYLESHEET = `
/* --- Wudlands defaults (override these in your own StoryStylesheet) --- */
/* The text is inset 20px from the edges; change it, 0 to 48px, with
   :root { --scene-gutter: 0px; } */
:root { --scene-gutter: 20px; }

/* Pictures are their own block over the full width, reaching back over the text
   inset to the edges. A picture with clickable areas always does (the platform's
   rules above); plain ones may be laid out by the story's own classes. */
.passage img {
	display: block;
	width: calc(100% + 2 * clamp(0px, var(--scene-gutter), 48px));
	max-width: none;
	height: auto;
	margin: 0 calc(-1 * clamp(0px, var(--scene-gutter), 48px)) 8px;
}

/* A fold-out (<details>) shows its triangle: SugarCube's normalize.css makes
   its <summary> a plain block, which hides it. */
.passage summary {
	display: list-item;
	cursor: pointer;
}
`;

// Wrap the author's StoryStylesheet with the Wudlands layers: overridable
// presentation defaults first (no !important, so the author can change them),
// then the author's own CSS, then authoritative platform mechanics last (with
// !important, so they always win). Called from publishStory so publish.ts needs
// only a one-line hook.
export function wudlandsStylesheet(authorStylesheet: string): string {
	return (
		WUDLANDS_DEFAULT_STYLESHEET +
		'\n' +
		authorStylesheet +
		'\n' +
		WUDLANDS_STYLESHEET
	);
}

// The author's StoryStylesheet again, from a published file (import.ts): the
// story check refuses the platform's rules in a story. The platform layer is
// cut where its first line starts, a line that is the same in every version of
// it, so files from before its last change (2026-11-22) lose it too. The
// defaults layer comes off in its current form only: the older one is a single
// .passage img rule the check accepts.
export function unwrapWudlandsStylesheet(stylesheet: string): string {
	const platformStart =
		'\n' + WUDLANDS_STYLESHEET.slice(0, WUDLANDS_STYLESHEET.indexOf('\n', 1));
	const at = stylesheet.lastIndexOf(platformStart);
	const css = at === -1 ? stylesheet : stylesheet.slice(0, at);
	const defaults = WUDLANDS_DEFAULT_STYLESHEET + '\n';

	return css.startsWith(defaults) ? css.slice(defaults.length) : css;
}

// The scene that holds a story's test party (docs/STORY-RULES.md "Test
// characters"): data, never played as a scene.
export const TEST_CHARACTERS_PASSAGE = 'TestCharacters';

/**
 * A story's test party as the server checked it (POST /api/auth/twine-test-party,
 * util/test-party.ts): `characters` is $char as the story reads it, leader
 * first, each with an `id`; `legendPairs` the Legend pairs, each one scale.
 */
export interface TestParty {
	characters: Record<string, unknown>[];
	legendPairs: [string, string][];
}

// JSON that can sit inside a <script> element: no "</script" can end it.
function scriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, '\\u003c')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

/**
 * The editor's Test, Run here and Play with a test party: puts it into $char
 * and $lead the way the engine does (engine/src/play.js), so a story behaves
 * as it will on the server.
 *
 * At every new scene (:passageinit) $char and $lead are fresh copies, $lead a
 * copy of the leader ($char[0]); nothing a story writes into them lasts except
 * Legend changes. Those - written to $char[n], to $lead or through a
 * <<for _i, _c range $char>> loop's _c - are added up per character and carried
 * to the next scene, plainly, each pair on one scale (a step toward cruelty
 * first takes mercy down), kept within 0-100. The server applies its own rules
 * on top (slower growth away from 0, the story's points), so its values can be
 * lower than Test's.
 *
 * SugarCube fires :passageinit before it saves the new scene's history step
 * (Engine.play), so the party put in here is what that step keeps: the step
 * before (State.current) holds the party as that scene was shown, and the
 * live values (State.variables) hold it with what the scene and the click
 * changed. When Test goes back or forward in the history, SugarCube restores a
 * step and shows it again: both are the same then, nothing is added, and the
 * scene gets the party it was first shown with.
 */
export function testPartyScript(party: TestParty): string {
	return `
;(function () {
	if (typeof State === 'undefined' || typeof $ === 'undefined') {
		return;
	}

	var PARTY = ${scriptJson(party.characters)};
	var OTHER = {};

	${scriptJson(party.legendPairs)}.forEach(function (pair) {
		OTHER[pair[0]] = pair[1];
		OTHER[pair[1]] = pair[0];
	});

	function copy(value) {
		return JSON.parse(JSON.stringify(value));
	}

	function number(value) {
		return typeof value === 'number' && isFinite(value) ? value : 0;
	}

	// Adds the Legend changes 'now' shows against 'shown' (the same character
	// as it was put in) to 'total', by character id.
	function addChanges(total, shown, now) {
		if (!shown || !now || typeof now !== 'object' || now.id !== shown.id) {
			return;
		}
		Object.keys(OTHER).forEach(function (name) {
			var change = number(now[name]) - number(shown[name]);

			if (change) {
				var changes = (total[shown.id] = total[shown.id] || {});

				changes[name] = (changes[name] || 0) + change;
			}
		});
	}

	// One change on its pair's scale, kept within 0-100 on either side.
	function apply(character, name, change) {
		var other = OTHER[name];
		var scale = number(character[name]) - number(character[other]) + change;

		scale = Math.max(-100, Math.min(100, scale));
		character[name] = scale > 0 ? scale : 0;
		character[other] = scale < 0 ? -scale : 0;
	}

	$(document).on(':passageinit', function () {
		var before = State.current ? State.current.variables : null;
		var vars = State.variables;
		var party;

		if (before && Array.isArray(before.char)) {
			var total = {};

			party = copy(before.char);
			if (Array.isArray(vars.char)) {
				vars.char.forEach(function (now, i) {
					addChanges(total, before.char[i], now);
				});
			}
			addChanges(total, before.lead, vars.lead);
			party.forEach(function (character) {
				var changes = total[character.id] || {};

				Object.keys(changes).forEach(function (name) {
					apply(character, name, changes[name]);
				});
			});
		} else {
			party = copy(PARTY);
		}
		vars.char = party;
		vars.lead = copy(party[0]);
	});
})();
`;
}

// Append the Wudlands runtime shim (the <<area>> hotspot macro, UI-bar collapse,
// etc.) after the author's Story JavaScript, so the published/previewed story
// has it without the author adding anything; with a test party, the lines that
// put it into $char and $lead. Called from publishStory.
export function wudlandsScript(
	authorScript: string,
	party?: TestParty,
	editorChecks = false
): string {
	return (
		authorScript +
		'\n' +
		WUDLANDS_RUNTIME +
		(editorChecks ? EDITOR_CHECKS_SCRIPT : '') +
		(party ? '\n' + testPartyScript(party) : '')
	);
}

// The author's Story JavaScript again, from a published file (import.ts): the
// runtime and anything after it (a test party's lines) taken off. The runtime
// has never changed, so this finds it in every such file.
export function unwrapWudlandsScript(script: string): string {
	const at = script.lastIndexOf('\n' + WUDLANDS_RUNTIME);

	return at === -1 ? script : script.slice(0, at);
}
