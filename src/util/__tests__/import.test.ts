import {importStories} from '../import';
import {fakeAppInfo, fakeStory} from '../../test-util';
import {publishArchive, publishStory} from '../publish';
import {
	unwrapWudlandsScript,
	unwrapWudlandsStylesheet
} from '../wudlands-runtime';

const testHtml = `
<tw-storydata name="Test" startnode="1" zoom="1.5" creator="Twine" creator-version="2.0.11" ifid="3AE380EE-4B34-4D0D-A8E2-BE624EB271C9" format="SugarCube" options="" hidden><tw-tag name="my-tag" color="purple" /><style role="stylesheet" id="twine-user-stylesheet" type="text/twine-css">* { color: red }
* { color: blue }</style><script role="script" id="twine-user-script" type="text/twine-javascript">alert('hi');</script><tw-passagedata pid="1" name="Untitled Passage" tags="foo bar" position="450,250" size="100,100">This is some text.

[[1]]</tw-passagedata>
<tw-passagedata pid="2" name="1" tags="" position="600,200" size="200,200">This is another &lt;&lt;passage&gt;&gt;.</tw-passagedata>
<tw-passagedata pid="3" name="&lt;hi&gt;" tags="" position="700,300">Another passage.</tw-passagedata>
</tw-storydata>
`;

const bareTestHtml = '<tw-storydata name="Test" hidden></tw-storydata>';

const maliciousImageHtml = `
<tw-storydata name="Test" hidden>
<img src="nonexistent" onerror="window.failed=true" />
</tw-storydata>
`;

describe('importStories', () => {
	it('creates a JavaScript object representation of HTML data', () => {
		const result = importStories(testHtml);

		expect(result.length).toBe(1);
		expect(typeof result[0].id).toBe('string');
		expect(result[0]).toEqual(
			expect.objectContaining({
				ifid: '3AE380EE-4B34-4D0D-A8E2-BE624EB271C9',
				name: 'Test',
				script: "alert('hi');",
				startPassage: result[0].passages[0].id,
				storyFormat: 'SugarCube',
				stylesheet: '* { color: red }\n* { color: blue }',
				tagColors: {
					'my-tag': 'purple'
				},
				zoom: 1.5
			})
		);
		expect(result[0].passages.length).toBe(3);
		result[0].passages.forEach(p => expect(typeof p.id).toBe('string'));
		expect(result[0].passages[0]).toEqual(
			expect.objectContaining({
				left: 450,
				name: 'Untitled Passage',
				tags: ['foo', 'bar'],
				text: 'This is some text.\n\n[[1]]',
				top: 250
			})
		);
		expect(result[0].passages[1]).toEqual(
			expect.objectContaining({
				height: 200,
				left: 600,
				name: '1',
				tags: [],
				text: 'This is another <<passage>>.',
				top: 200,
				width: 200
			})
		);
		expect(result[0].passages[2]).toEqual(
			expect.objectContaining({
				left: 700,
				name: '<hi>',
				tags: [],
				text: 'Another passage.',
				top: 300
			})
		);
	});

	it('handles malformed HTML data', () => {
		let result = importStories('');

		expect(result).toEqual([]);
		result = importStories('<tw-storydata></tw-storydata>');
		expect(typeof result[0].id).toBe('string');
		expect(result[0]).toEqual(
			expect.objectContaining({
				passages: [],
				tagColors: {}
			})
		);
	});

	it.todo('handles malformed passage size attributes');
	it.todo('handles malformed passage position attributes');

	it("doesn't trigger onerror attributes of image tags in the HTML", () => {
		// This is unfortunately not a very representative test because
		// the DOM implementation used in tests doesn't trigger the problematic
		// behavior that a real browser would, but is here for documentation.
		// See https://github.com/klembot/twinejs/issues/1706

		importStories(maliciousImageHtml);
		expect((window as any).failed).toBeUndefined();
	});

	it('handles HTML data without expected attributes', () => {
		const result = importStories(bareTestHtml);

		expect(result.length).toBe(1);
		expect(typeof result[0].id).toBe('string');
		expect(result[0]).toEqual(
			expect.objectContaining({
				name: 'Test',
				passages: [],
				script: '',
				stylesheet: '',
				tagColors: {}
			})
		);
	});

	it("allows setting the story's creation date manually", () => {
		const forceDate = new Date(Date.parse('January 1, 1987'));
		const result = importStories(testHtml, forceDate);

		expect(result[0].lastUpdate).toBe(forceDate);
	});

	it('links passages to their parent story', () => {
		const result = importStories(testHtml);

		expect(
			result.every(story =>
				story.passages.every(passage => passage.story === story.id)
			)
		).toBe(true);
	});
});

// Publishing wraps a story's script and stylesheet in the Wudlands layers
// (wudlands-runtime.ts); a story imported from a published file or an archive
// must keep only what its author wrote, or its next submission is refused for
// the platform's own CSS.
describe('importStories() of a published story', () => {
	const appInfo = fakeAppInfo();

	it("keeps only the story's own script and stylesheet", () => {
		const story = fakeStory(1);
		const [imported] = importStories(publishStory(story, appInfo));

		expect(imported.script).toBe(story.script);
		expect(imported.stylesheet).toBe(story.stylesheet);
	});

	it('also when the story has neither', () => {
		const story = {...fakeStory(1), script: '', stylesheet: ''};
		const [imported] = importStories(publishStory(story, appInfo));

		expect(imported.script).toBe('');
		expect(imported.stylesheet).toBe('');
	});

	it("takes a test party's lines off with the runtime", () => {
		const story = fakeStory(1);
		const party = {
			characters: [{id: 'test1', name: 'Grimjaw Ironfoot', mercy: 0}],
			legendPairs: [['mercy', 'cruelty']] as [string, string][]
		};
		const [imported] = importStories(publishStory(story, appInfo, {party}));

		expect(imported.script).toBe(story.script);
	});

	it('reads an archive, which holds no Wudlands layers, the same way', () => {
		const stories = [fakeStory(1), fakeStory(1)];
		const imported = importStories(publishArchive(stories, appInfo));

		expect(imported.map(s => [s.script, s.stylesheet])).toEqual(
			stories.map(s => [s.script, s.stylesheet])
		);
	});

	it('takes the platform CSS off a file from before 2026-11-22 too', () => {
		// Both layers were shorter then; the platform layer began with the same line.
		const oldDefaults =
			'\n/* --- Wudlands defaults (override these in your own StoryStylesheet) --- */\n' +
			'.passage img {\n\tdisplay: block;\n}\n';
		const oldPlatform =
			'\n/* --- Wudlands: collapse the UI bar to a floating toggle --- */\n' +
			'#ui-bar.stowed { left: -17.5em !important; }\n';

		expect(
			unwrapWudlandsStylesheet(
				oldDefaults + '\n.mine { color: red; }\n' + oldPlatform
			)
		).toBe(oldDefaults + '\n.mine { color: red; }');
	});

	it('leaves a script and stylesheet without the layers as they are', () => {
		expect(unwrapWudlandsScript("alert('hi');")).toBe("alert('hi');");
		expect(unwrapWudlandsStylesheet('* { color: red }')).toBe(
			'* { color: red }'
		);
	});
});
