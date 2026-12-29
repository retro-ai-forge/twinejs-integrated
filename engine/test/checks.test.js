// Skill checks (<<check>>, src/util/wudlands-runtime.ts; the app's
// ARCHITECTURE.md "Skill checks"), in the real SugarCube 2.37.3. The editor's
// own Test, Run here and Play (publishStory's `editorChecks`) show the button
// as players see it, doing nothing, with [✓] and [✗] after it leading to the
// success and the failure scene. The engine never offers those two, nor the
// button as an ordinary choice: the server rolls a check.

const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM, VirtualConsole} = require('jsdom');
const shims = require('../src/shims');
const {editorStory, sugarCubeSource} = require('../src/page');
const {publishStoryWithFormat} = require('../build/publish');
const {story, Player, text} = require('./helpers');

const SCENES = {
	Cliff: 'The rock is wet. <<check climb_up hard "Climb the cliff" [[Cliff top]] [[Cliff bottom]]>> ' +
		'<<check swim fair party "Swim the river" [[Far bank]] [[Swept away]]>> ' +
		'<<check climb_up easy pick "Send a climber" [[Cliff top]] [[Cliff bottom]]>> [[Walk around|Path]]',
	'Cliff top': 'You made it.',
	'Cliff bottom': 'You fell.',
	'Far bank': 'Across.',
	'Swept away': 'Gone downstream.',
	Path: 'The long way.'
};

function editorPage({editorChecks}) {
	const passages = Object.entries(SCENES).map(([name, body], i) => ({id: `p${i}`, name, text: body, tags: []}));
	const doc = editorStory({name: 'Checks', storyData: {startPassage: 'p0'}, passages});
	doc.script = '';
	return publishStoryWithFormat(doc, sugarCubeSource(), {name: 'Twine', version: '2.12.1'}, {editorChecks});
}

async function open(html) {
	const errors = [];
	const virtualConsole = new VirtualConsole();
	virtualConsole.on('jsdomError', error => {
		if (!/Not implemented/.test(error.message)) {
			errors.push(error.message);
		}
	});
	const dom = new JSDOM(html, {
		url: 'http://editor.invalid/',
		runScripts: 'dangerously',
		pretendToBeVisual: true,
		virtualConsole,
		beforeParse: window => shims.install(window, {onError: message => errors.push(message)})
	});
	const sc = () => dom.window.SugarCube;
	const passage = () => dom.window.document.querySelector('#passages .passage');
	const game = {
		window: dom.window,
		errors,
		passage,
		async shown(name) {
			const deadline = Date.now() + 3000;
			while (!(sc() && sc().State && sc().State.passage === name && passage() && passage().textContent.trim())) {
				if (Date.now() > deadline) {
					throw new Error(`never showed ${name}; errors: ${errors.join(' | ')}`);
				}
				await new Promise(resolve => setTimeout(resolve, 5));
			}
			assert.deepEqual(errors, []);
		},
		close: () => dom.window.close()
	};
	return game;
}

test('in the editor a check shows its button doing nothing, then [✓] and [✗]', async () => {
	const game = await open(editorPage({editorChecks: true}));
	try {
		await game.shown('Cliff');
		const checks = [...game.passage().querySelectorAll('.wud-check')];
		assert.equal(checks.length, 3);
		const [climb, swim, pick] = checks;
		const button = climb.querySelector('.wud-check-button');
		assert.equal(button.disabled, true);
		assert.equal(button.textContent.replace(/\s+/g, ' ').trim(), 'Climb the cliff HARD');
		assert.equal(climb.dataset.who, 'lead');
		assert.equal(swim.dataset.who, 'party');
		assert.equal(pick.dataset.who, 'pick');
		assert.match(pick.querySelector('.wud-check-who').textContent, /^Lead /);
		assert.equal(climb.querySelector('.wud-check-pass').title, 'Success: Cliff top');
		assert.equal(climb.querySelector('.wud-check-fail').title, 'Failure: Cliff bottom');
	} finally {
		game.close();
	}
});

test('[✓] goes to the success scene, [✗] to the failure scene', async () => {
	for (const [which, scene] of [['.wud-check-pass', 'Cliff top'], ['.wud-check-fail', 'Cliff bottom']]) {
		const game = await open(editorPage({editorChecks: true}));
		try {
			await game.shown('Cliff');
			game.passage().querySelector(`.wud-check ${which}`).click();
			await game.shown(scene);
		} finally {
			game.close();
		}
	}
});

test('published without editorChecks a check has no [✓] and [✗]', async () => {
	const game = await open(editorPage({editorChecks: false}));
	try {
		await game.shown('Cliff');
		assert.equal(game.passage().querySelectorAll('.wud-check').length, 3);
		assert.equal(game.passage().querySelectorAll('.wud-check-author').length, 0);
	} finally {
		game.close();
	}
});

test('the engine offers neither a check button nor [✓] and [✗] as choices', async () => {
	const answer = await new Player(story(SCENES)).start();
	assert.equal(answer.status, 'ok');
	assert.deepEqual(answer.choices, [{label: 'Walk around'}]);
	assert.doesNotMatch(answer.html, /wud-check-(pass|fail|author)/);
	assert.match(text(answer), /Climb the cliff HARD/);
});

test('the engine says which checks the scene shows and marks their buttons', async () => {
	const scenes = {
		...SCENES,
		Cliff: '<<check climb_up hard "Climb the cliff" [[Cliff top]] [[Cliff bottom]]>> ' +
			'<<if false>><<check swim fair "Swim the river" [[Far bank]] [[Swept away]]>><</if>> ' +
			'<<check climb_up easy pick "Send a climber" [[Cliff top]] [[Cliff bottom]]>> [[Walk around|Path]]'
	};
	const player = new Player(story(scenes));
	const answer = await player.start();
	// Only the checks the player can see, by their text without the level.
	assert.deepEqual(answer.checks, [{label: 'Climb the cliff'}, {label: 'Send a climber'}]);
	assert.match(answer.html, /<button class="wud-check-button" data-check="0">/);
	assert.match(answer.html, /data-check="1"/);
	assert.match(answer.html, /class="wud-check-who" data-check-who="1"/);
	// The mark's span stays, empty: the tale page draws the mark into it.
	assert.match(answer.html, /<span class="wud-check-mark wud-check-mark-lead"><\/span>/);
	// No disabled button and nothing behind it: the tale page sends the check by its place.
	assert.doesNotMatch(answer.html, /disabled|data-who|Cliff (top|bottom)/);
	// A check's button is never clicked in the engine...
	assert.equal((await player.click('Climb the cliff')).status, 'refused');
	// ...the server rolls it and moves on to the scene it decided.
	const moved = await player.move('Cliff bottom');
	assert.equal(moved.status, 'ok');
	assert.equal(moved.scene.name, 'Cliff bottom');
	assert.deepEqual(moved.checks, []);
});
