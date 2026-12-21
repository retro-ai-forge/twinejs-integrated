import {StoryVersion} from '../../store/persistence/cloud-sync/cloud-api';
import {fakePassage, fakeStory} from '../../test-util';
import {changesText, sameText, versionProps} from '../platform-version';

const story = {
	...fakeStory(0),
	id: 'mine',
	passages: [
		{...fakePassage(), id: 'a', name: 'Start', text: 'Mine', tags: ['x', 'y'], story: 'mine'},
		{...fakePassage(), id: 'b', name: 'Old', text: 'Gone', tags: [], story: 'mine'}
	],
	startPassage: 'a',
	script: '',
	stylesheet: ''
};

function version(props: Partial<StoryVersion> = {}): StoryVersion {
	const passage = {...fakePassage(), tags: [], story: 'review-1'};

	return {
		from: 'submission',
		storyId: 'mine',
		ifid: 'X',
		name: 'Another name',
		lastUpdate: '2026-12-21T10:00:00+00:00',
		storyData: {startPassage: 'r1', stylesheet: 'body {}', zoom: 0.3},
		passages: [
			{...passage, id: 'r1', name: 'Start', text: 'Theirs'},
			{...passage, id: 'r2', name: 'New', text: 'Added'}
		],
		images: [],
		deletedImages: [],
		edit: 'e1',
		...props
	};
}

describe('versionProps', () => {
	it('keeps the ids of scenes the story has, and nothing of the submission\'s', () => {
		const props = versionProps(story, version());

		expect(props.passages.map(({name, text}) => [name, text])).toEqual([
			['Start', 'Theirs'],
			['New', 'Added']
		]);
		expect(props.passages[0].id).toBe('a');
		expect(['a', 'b', 'r1', 'r2']).not.toContain(props.passages[1].id);
		expect(props.passages.every(passage => passage.story === 'mine')).toBe(true);
		expect(props.startPassage).toBe('a');
		expect(props.stylesheet).toBe('body {}');
		// The story keeps its own name and the map's settings.
		expect(Object.keys(props).sort()).toEqual(['passages', 'script', 'startPassage', 'stylesheet']);
	});

	it('brings the TestCharacters scene back as it was written', () => {
		const scene = {text: '[\n1]', tags: ['t'], left: 25, top: 475, width: 100, height: 200};
		const {passages} = versionProps(story, version({testCharactersScene: scene}));

		expect(passages[2]).toMatchObject({name: 'TestCharacters', story: 'mine', ...scene});
		expect(versionProps(story, version({testCharactersScene: null})).passages).toHaveLength(2);
	});
});

describe('sameText', () => {
	it('compares what a story says, not where its scenes lie', () => {
		const moved = {
			...story,
			passages: [...story.passages].reverse().map(p => ({...p, left: p.left + 25, tags: [...p.tags].reverse()}))
		};

		expect(sameText(story, moved)).toBe(true);
		expect(sameText(story, {...story, script: 'x'})).toBe(false);
		expect(sameText(story, versionProps(story, version()))).toBe(false);
	});
});

describe('changesText', () => {
	it.each([
		[['Cave'], [], 'Cave'],
		[['Cave', 'Hall'], ['a.webp'], 'Cave, Hall, 1 image'],
		[['A', 'B', 'C', 'D', 'E'], [], 'A, B, C, D and 1 more scene'],
		[['A', 'B', 'C', 'D', 'E', 'F'], ['a', 'b'], 'A, B, C, D and 2 more scenes, 2 images'],
		[[], ['a', 'b'], '2 images']
	])('names scenes %j and images %j', (scenes, images, text) => {
		expect(changesText({edit: 'e', images, scenes})).toBe(text);
	});
});
