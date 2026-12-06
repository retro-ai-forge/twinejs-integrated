// The editor's Test with a test party (src/util/wudlands-runtime.ts
// testPartyScript), played in the real SugarCube 2.37.3: the page the editor's
// Test, Run here and Play build when a story has a TestCharacters scene, from
// the editor's own publish code. $char and $lead behave as the engine sets
// them (play.js): fresh copies at every new scene, only Legend changes carried
// on, and going back in Test shows a scene with the party it was shown with.

const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM, VirtualConsole} = require('jsdom');
const shims = require('../src/shims');
const {editorStory, sugarCubeSource} = require('../src/page');
const {publishStoryWithFormat} = require('../build/publish');
const {LEGEND_PAIRS} = require('../src/legend-names');

const LEGEND_ZERO = Object.fromEntries(LEGEND_PAIRS.flat().map(name => [name, 0]));

// As the server's check answers it (backend/test_characters.py story_party).
const PARTY = {
	characters: [
		{id: 'test1', firstName: 'Grimjaw', lastName: 'Ironfoot', name: 'Grimjaw Ironfoot', might: 18,
			equipment: ['rope_1', 'rope', 'pickaxe_2', 'pickaxe_1', 'pickaxe'], ...LEGEND_ZERO},
		{id: 'test2', firstName: 'Elara', lastName: 'Moonwhisper', name: 'Elara Moonwhisper', might: 6,
			equipment: ['bow_2', 'bow_1', 'bow'], ...LEGEND_ZERO, courage: 2}
	],
	legendPairs: LEGEND_PAIRS
};

const SCENES = {
	StoryInit: '<<set $seen to 0>>',
	Start: '<<print $lead.name>> leads <<print $char.length>>.<<set $lead.mercy += 3>> [[Camp]]',
	Camp: '<<for _i, _c range $char>><<set _c.courage += 1>><</for>><<set $lead.might to 1>> [[Pit]]',
	Pit: '<<set $lead.cruelty += 5>> [[End]]',
	End: 'The end. <<if $lead.equipment.includes("pickaxe_2")>>Pickaxe.<</if>>',
	TestCharacters: '[{"firstName": "Grimjaw"}]'
};

function page({startScene = "Start", party = PARTY} = {}) {
	const passages = Object.entries(SCENES).map(([name, text], i) => ({id: `p${i}`, name, text, tags: []}));
	const story = editorStory({
		name: 'Party test',
		storyData: {startPassage: passages.find(p => p.name === startScene).id},
		passages
	});
	story.script = '';
	return publishStoryWithFormat(story, sugarCubeSource(), {name: 'Twine', version: '2.12.1'}, {party: party || undefined});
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
	const game = {
		window: dom.window,
		errors,
		get vars() {
			return sc().State.variables;
		},
		get scene() {
			return sc().State.passage;
		},
		get text() {
			const el = dom.window.document.querySelector('#passages .passage');
			return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
		},
		async shown(name) {
			const deadline = Date.now() + 3000;
			while (!(sc() && sc().State && sc().State.passage === name && game.text)) {
				if (Date.now() > deadline) {
					throw new Error(`never showed ${name}; errors: ${errors.join(' | ')}; text: ${game.text}`);
				}
				await new Promise(resolve => setTimeout(resolve, 5));
			}
			assert.deepEqual(errors, []);
		},
		async play(name) {
			sc().Engine.play(name);
			await game.shown(name);
		},
		async back(name) {
			sc().Engine.backward();
			await game.shown(name);
		},
		async forward(name) {
			sc().Engine.forward();
			await game.shown(name);
		},
		close: () => dom.window.close()
	};
	return game;
}

test('Test puts the test party into $char and $lead and leaves its scene out', async () => {
	const game = await open(page());
	try {
		await game.shown('Start');
		assert.match(game.text, /^Grimjaw Ironfoot leads 2\./);
		assert.equal(game.window.SugarCube.Story.has('TestCharacters'), false);
		assert.equal(game.vars.lead.equipment.includes('pickaxe_1'), true);
		// Within a scene $lead is its own copy, as in the engine.
		assert.equal(game.vars.lead.mercy, 3);
		assert.equal(game.vars.char[0].mercy, 0);
		assert.equal(game.vars.seen, 0);
	} finally {
		game.close();
	}
});

test('Legend changes go on to the next scene; other writes are gone', async () => {
	const game = await open(page());
	try {
		await game.shown('Start');
		await game.play('Camp');
		// $lead.mercy += 3 from Start reached the leader everywhere.
		assert.equal(game.vars.char[0].mercy, 3);
		assert.equal(game.vars.lead.mercy, 3);
		// The loop's _c changes are in $char at once, $lead gets them next scene.
		assert.deepEqual(Array.from(game.vars.char, c => c.courage), [1, 3]);
		assert.equal(game.vars.lead.courage, 0);

		await game.play('Pit');
		assert.equal(game.vars.lead.courage, 1);
		// $lead.might to 1 isn't a Legend value: the next scene has the real one.
		assert.equal(game.vars.lead.might, 18);

		await game.play('End');
		// cruelty += 5 on mercy 3: one scale, so mercy goes first.
		assert.equal(game.vars.lead.mercy, 0);
		assert.equal(game.vars.lead.cruelty, 2);
		assert.equal(game.vars.char[0].cruelty, 2);
		assert.match(game.text, /Pickaxe\./);
	} finally {
		game.close();
	}
});

test('Going back and forward in Test shows each scene with the party it had', async () => {
	const game = await open(page());
	try {
		await game.shown('Start');
		await game.play('Camp');
		await game.play('Pit');
		await game.play('End');

		await game.back('Pit');
		// As Pit was shown: mercy 3, no cruelty (Pit's own text adds 5 to $lead again).
		assert.equal(game.vars.char[0].mercy, 3);
		assert.equal(game.vars.char[0].cruelty, 0);
		assert.equal(game.vars.lead.cruelty, 5);

		await game.forward('End');
		assert.equal(game.vars.lead.mercy, 0);
		assert.equal(game.vars.lead.cruelty, 2);

		// A new way from an earlier scene starts from that scene's party again.
		await game.back('Pit');
		await game.back('Camp');
		await game.play('End');
		assert.equal(game.vars.lead.mercy, 3);
		assert.equal(game.vars.lead.cruelty, 0);
		assert.deepEqual(Array.from(game.vars.char, c => c.courage), [1, 3]);
	} finally {
		game.close();
	}
});

test('Run here starts with the party too', async () => {
	const game = await open(page({startScene: 'Pit'}));
	try {
		await game.shown('Pit');
		assert.equal(game.vars.char[0].name, 'Grimjaw Ironfoot');
		await game.play('End');
		assert.equal(game.vars.lead.cruelty, 5);
	} finally {
		game.close();
	}
});

test('Without a party nothing changes: no $char, and the TestCharacters scene stays', async () => {
	const game = await open(page({party: null, startScene: 'End'}));
	try {
		const deadline = Date.now() + 3000;
		while (!game.text && Date.now() < deadline) {
			await new Promise(resolve => setTimeout(resolve, 5));
		}
		// The scene reads $lead, which only a party gives: SugarCube's error.
		assert.match(game.text, /Error/);
		assert.equal(game.window.SugarCube.Story.has('TestCharacters'), true);
	} finally {
		game.close();
	}
});
