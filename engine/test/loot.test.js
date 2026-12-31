// Loot (<<loot place level>>, src/util/wudlands-runtime.ts; the app's
// ARCHITECTURE.md "Loot"), in the real SugarCube 2.37.3. The command leaves only
// an empty mark: the engine says which places and levels the scene shows and
// takes the marks out, the server rolls what was found. Only the editor's own
// Test, Run here and Play write the place and the level on the mark.

const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM, VirtualConsole} = require('jsdom');
const shims = require('../src/shims');
const {editorStory, sugarCubeSource} = require('../src/page');
const {publishStoryWithFormat} = require('../build/publish');
const {story, Player} = require('./helpers');

const SCENES = {
	Crypt: 'Something glints between the bones.\n<<loot crypt medium>>\n' +
		'<<if false>><<loot noble_house high>><</if>><<if true>><<loot graveyard low>><</if>>[[Up->Yard]]',
	Yard: 'Fresh air. [[Down->Crypt]]'
};

test('the engine says which loot the scene shows and takes the marks out', async () => {
	const player = new Player(story(SCENES));
	const answer = await player.start();
	assert.equal(answer.status, 'ok');
	// Only what the player reached: not the one in the false <<if>>.
	assert.deepEqual(answer.loots, [{place: 'crypt', level: 'medium'}, {place: 'graveyard', level: 'low'}]);
	assert.doesNotMatch(answer.html, /wud-loot|graveyard|medium|data-place/i);
	// Nor the line the command stood on.
	assert.match(answer.html, /between the bones\.<br><a /);
	const up = await player.click('Up');
	assert.deepEqual(up.loots, []);
	// It says so again when the scene comes back: once per run is the server's.
	assert.equal((await player.click('Down')).loots.length, 2);
});

async function editorScene(editorChecks) {
	const passages = Object.entries(SCENES).map(([name, body], i) => ({id: `p${i}`, name, text: body, tags: []}));
	const doc = editorStory({name: 'Loot', storyData: {startPassage: 'p0'}, passages});
	doc.script = '';
	const html = publishStoryWithFormat(doc, sugarCubeSource(), {name: 'Twine', version: '2.12.1'}, {editorChecks});
	const errors = [];
	const dom = new JSDOM(html, {
		url: 'http://editor.invalid/',
		runScripts: 'dangerously',
		pretendToBeVisual: true,
		virtualConsole: new VirtualConsole(),
		beforeParse: window => shims.install(window, {onError: message => errors.push(message)})
	});
	try {
		const deadline = Date.now() + 3000;
		let passage;
		while (!(passage = dom.window.document.querySelector('#passages .passage')) || !passage.textContent.trim()) {
			assert.ok(Date.now() < deadline, `never shown: ${errors.join(' | ')}`);
			await new Promise(resolve => setTimeout(resolve, 5));
		}
		assert.deepEqual(errors, []);
		return [...passage.querySelectorAll('.wud-loot')].map(el => el.textContent);
	} finally {
		dom.window.close();
	}
}

test("only the editor's own Test writes the place and the level on the mark", async () => {
	assert.deepEqual(await editorScene(true), ['✦ Loot: crypt, medium', '✦ Loot: graveyard, low']);
	assert.deepEqual(await editorScene(false), ['', '']);
});
