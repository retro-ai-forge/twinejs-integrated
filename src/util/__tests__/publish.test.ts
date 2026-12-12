import escape from 'lodash/escape';
import * as publish from '../publish';
import {AppInfo} from '../app-info';
import {Passage, Story} from '../../store/stories';
import {fakeAppInfo, fakePassage, fakeStory} from '../../test-util';
import {wudlandsScript, wudlandsStylesheet} from '../wudlands-runtime';

function toDOM(htmlSource: string, dive = true): Element {
	const container = document.createElement('div');

	container.innerHTML = htmlSource;

	if (dive) {
		if (!container.firstChild) {
			throw new Error("Can't dive into an element with no child elements");
		}

		return container.firstChild as Element;
	}

	return container;
}

// See https://github.com/iftechfoundation/twine-specs/blob/master/twine-2-htmloutput-spec.md

function checkPassageElAgainstData(el: Element, passage: Passage) {
	const stringPid = el.getAttribute('pid');

	if (!stringPid) {
		throw new Error('Element has no pid attribute');
	}

	expect(parseInt(stringPid)).not.toBeNaN();
	expect(el.getAttribute('name')).toBe(passage.name);
	expect(el.getAttribute('tags')).toBe(passage.tags.join(' '));
	expect(el.getAttribute('position')).toBe(`${passage.left},${passage.top}`);
	expect(el.getAttribute('size')).toBe(`${passage.width},${passage.height}`);
}

function checkStoryElAgainstData(
	el: Element,
	story: Story,
	appInfo: AppInfo,
	bare = false
) {
	expect(el.getAttribute('name')).toBe(story.name);
	expect(el.getAttribute('creator')).toBe(appInfo.name);
	expect(el.getAttribute('creator-version')).toBe(appInfo.version);
	expect(el.getAttribute('ifid')).toBe(story.ifid);
	expect(el.getAttribute('format')).toBe(story.storyFormat);
	expect(el.getAttribute('format-version')).toBe(story.storyFormatVersion);
	expect(el.getAttribute('tags')).toBe(story.tags.join(' '));
	expect(el.getAttribute('zoom')).toBe(story.zoom.toString());

	const styleEls = el.querySelectorAll('[type="text/twine-css"]');

	expect(styleEls.length).toBe(1);
	// The story's own CSS, between the Wudlands layers unless bare
	// (wudlands-runtime.ts).
	expect(styleEls[0].textContent).toBe(
		bare ? story.stylesheet : wudlandsStylesheet(story.stylesheet)
	);

	const scriptEls = el.querySelectorAll('[type="text/twine-javascript"]');

	expect(scriptEls.length).toBe(1);
	// The story's own script, then the Wudlands runtime unless bare.
	expect(scriptEls[0].textContent).toBe(
		bare ? story.script : wudlandsScript(story.script)
	);

	const tagEls = el.querySelectorAll('tw-tag');

	expect(tagEls.length).toBe(Object.keys(story.tagColors).length);

	Object.keys(story.tagColors).forEach((tag, index) => {
		expect(tagEls[index].getAttribute('name')).toBe(tag);
		expect(tagEls[index].getAttribute('color')).toBe(story.tagColors[tag]);
	});

	const passageEls = el.querySelectorAll('tw-passagedata');

	story.passages.forEach((passage, index) =>
		checkPassageElAgainstData(passageEls[index], passage)
	);
}

let appInfo: AppInfo;
let story: Story;

beforeEach(() => {
	appInfo = fakeAppInfo();
	story = fakeStory(2);
	story.tags = ['story-tags', 'that-are-<escaped>'];
	Object.assign(story.passages[0], {
		name: 'A Name Which Needs <Escaping>',
		tags: ['tags', 'that-are-<escaped>'],
		text: 'Body text which is <escaped>'
	});
	Object.assign(story.passages[1], {
		tags: [],
		text: 'More body text.\n\nAnother paragraph.'
	});
});

describe('publishArchive()', () => {
	it('publishes an archive of all stories, without the Wudlands layers: it is imported again, never played', () => {
		const result = publish.publishArchive([story, story], appInfo);

		expect(typeof result).toBe('string');

		const storyEls = toDOM(result, false).querySelectorAll('tw-storydata');

		expect(storyEls.length).toBe(2);

		Array.from(storyEls).forEach(el =>
			checkStoryElAgainstData(el, story, appInfo, true)
		);
	});
});

describe('publishPassage()', () => {
	it('publishes a passage to HTML', () => {
		const passage = fakePassage();
		const result = publish.publishPassage(passage, 100);

		expect(typeof result).toBe('string');
		checkPassageElAgainstData(toDOM(result), passage);
	});
});

describe('publishStory()', () => {
	it('publishes a story to HTML', () => {
		const result = publish.publishStory(story, appInfo);

		expect(typeof result).toBe('string');
		checkStoryElAgainstData(toDOM(result), story, appInfo);
	});

	it('passes through format options', () => {
		const result = toDOM(
			publish.publishStory(story, appInfo, {
				formatOptions: '<<test option>>'
			})
		);

		expect(result.getAttribute('options')).toBe('<<test option>>');
	});

	it('allows overriding the starting passage', () => {
		const result = toDOM(
			publish.publishStory(story, appInfo, {
				startId: story.passages[1].id
			})
		);

		const startPassageData = result.querySelector(
			`tw-passagedata[name="${story.passages[1].name}"]`
		);

		expect(result.getAttribute('startnode')).toBe(
			startPassageData?.getAttribute('pid')
		);
	});

	it('throws an error if the story has no starting point and one is not overridden', () => {
		(story.startPassage as any) = undefined;
		expect(() => publish.publishStory(story, appInfo)).toThrow();
	});

	describe('when the starting passage does not exist', () => {
		it('throws an error if start is not optional', () => {
			story.startPassage = 'nonexistent';
			expect(() => publish.publishStory(story, appInfo)).toThrow();
		});

		it("doesn't throw an error if start is optional", () => {
			story.startPassage = 'nonexistent';
			expect(() =>
				publish.publishStory(story, appInfo, {startOptional: true})
			).not.toThrow();
		});
	});
});

describe('publishStoryWithFormat()', () => {
	it('binds a story to a format', () => {
		let result = publish.publishStoryWithFormat(
			story,
			'{{STORY_NAME}}',
			appInfo
		);

		expect(result).toBe(escape(story.name));
		result = publish.publishStoryWithFormat(story, '{{STORY_DATA}}', appInfo);
		expect(typeof result).toBe('string');
		checkStoryElAgainstData(toDOM(result), story, appInfo);
	});
});

describe('publishStory() with a test party', () => {
	const party = {
		characters: [{id: 'test1', name: 'Grimjaw </script> Ironfoot', mercy: 0}],
		legendPairs: [['mercy', 'cruelty']] as [string, string][]
	};

	beforeEach(() => {
		story.passages.push(
			fakePassage({name: 'TestCharacters', text: '[{"firstName": "Grimjaw"}]'})
		);
		story.startPassage = story.passages[0].id;
	});

	it('leaves the TestCharacters scene out: it is data, never a scene', () => {
		const result = toDOM(publish.publishStory(story, appInfo, {party}));
		const names = Array.from(result.querySelectorAll('tw-passagedata')).map(
			el => el.getAttribute('name')
		);

		expect(names).toEqual([story.passages[0].name, story.passages[1].name]);
		expect(result.getAttribute('startnode')).toBe('1');
	});

	it('puts the party into the story script, safe inside a <script> element', () => {
		const output = publish.publishStory(story, appInfo, {party});
		const script = toDOM(output).querySelector('#twine-user-script');

		expect(script?.textContent).toContain('var PARTY = [{"id":"test1"');
		expect(script?.textContent).toContain(':passageinit');
		expect(output).not.toContain('Grimjaw </script>');
		expect(script?.textContent).toContain('Grimjaw \\u003c/script> Ironfoot');
	});

	it('keeps the scene and adds no party lines without a party', () => {
		const result = toDOM(publish.publishStory(story, appInfo));

		expect(result.querySelector('tw-passagedata[name="TestCharacters"]')).not.toBeNull();
		expect(result.querySelector('#twine-user-script')?.textContent).not.toContain(
			'var PARTY'
		);
	});

	it('refuses to start from the TestCharacters scene', () => {
		expect(() =>
			publish.publishStory(story, appInfo, {party, startId: story.passages[2].id})
		).toThrow('TestCharacters holds the test party, not a scene');
	});

	it('passes the party through when binding a format', () => {
		const result = publish.publishStoryWithFormat(story, '{{STORY_DATA}}', appInfo, {
			party
		});

		expect(result).toContain('var PARTY = ');
		expect(result).not.toContain('name="TestCharacters"');
	});
});
