// The engine's own lines in the story page, placed where the Story JavaScript
// goes (before the platform runtime). A story's own Story JavaScript is never
// played: the story check requires it to be empty, and the engine replaces it.
//
// They tell SugarCube to keep a single history step (the saved state stays a
// few hundred bytes; visited() keeps counting through SugarCube's list of
// expired scenes) and hand two scene events to the engine (window.__wud, set
// before SugarCube starts, see play.js):
//   :passageinit - a scene is about to be drawn: Run away is offered again
//                  ($meta_allowRunAway true: a scene switches it off only for
//                  itself, docs/STORY-RULES.md), and the engine puts the party in
//                  ($char, $lead, $picked) and counts what the click changed
//   :passageend  - the scene is drawn: the engine reads the result
//
// They also turn on SugarCube's seeded random numbers (State.prng), with a seed
// the engine makes (play.js) and takes back out of the page at once. SugarCube
// keeps the seed in the state it saves and each scene's count of numbers drawn
// before it, so a scene shown again for a click draws the same numbers as when
// the player saw it: the same text and the same choices (APP_INTEGRATION_HEADLESS.md
// "Random numbers in a story"). On a step SugarCube puts the saved seed back.
exports.ENGINE_HOOKS = `
;(function () {
	if (typeof Config === 'undefined' || typeof $ === 'undefined') {
		return;
	}
	Config.history.maxStates = 1;
	Config.history.controls = false;
	Config.debug = false;

	if (window.__wud) {
		State.prng.init(window.__wud.seed);
		delete window.__wud.seed;
	}

	function nameOf(ev) {
		return ev && ev.passage ? ev.passage.name || ev.passage.title : '';
	}

	$(document).on(':passageinit', function (ev) {
		State.variables.meta_allowRunAway = true;
		if (window.__wud) {
			window.__wud.passageInit(nameOf(ev));
		}
	});
	$(document).on(':passageend', function (ev) {
		if (window.__wud) {
			window.__wud.passageEnd(nameOf(ev));
		}
	});
})();
`;
