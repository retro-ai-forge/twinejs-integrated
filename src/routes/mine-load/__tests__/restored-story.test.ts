import {StoryVersion} from '../../../store/persistence/cloud-sync/cloud-api';
import {fakePassage} from '../../../test-util';
import {restoredStory} from '../restored-story';

const version = (more: Partial<StoryVersion> = {}): StoryVersion => ({
	from: 'submission',
	storyId: 'story-1',
	ifid: 'IFID-1',
	name: 'Bell',
	lastUpdate: '2026-12-20T10:00:00+00:00',
	storyData: {startPassage: 'p1', storyFormat: 'SugarCube', storyFormatVersion: '2.37.3'},
	passages: [
		{...fakePassage(), id: 'p1', name: 'Start', text: 'Ring it [[End]]', tags: []},
		{...fakePassage(), id: 'p2', name: 'End', text: 'The end.', tags: []}
	],
	testCharactersScene: null,
	images: [],
	deletedImages: [],
	edit: null,
	...more
} as StoryVersion);

describe('restoredStory', () => {
	it('is the author story again: its id and IFID, fresh scene ids, the start kept', () => {
		const story = restoredStory(version(), []);

		expect([story.id, story.ifid, story.name]).toEqual(['story-1', 'IFID-1', 'Bell']);
		expect(story.passages.map(({id}) => id)).not.toContain('p1');
		expect(story.passages.find(({name}) => name === 'Start')!.id).toBe(story.startPassage);
		expect(story.passages.every(passage => passage.story === 'story-1')).toBe(true);
		// Newer than the cloud's: the editor saves it there.
		expect(story.lastUpdate.getTime()).toBeGreaterThan(Date.parse('2026-12-21'));
	});

	it('brings back the stored TestCharacters scene, once', () => {
		const scene = {text: '[{"name":"Grimjaw"}]', tags: ['party'], left: 10, top: 20, width: 100, height: 200};
		const story = restoredStory(version({testCharactersScene: scene}), []);
		const party = story.passages.filter(({name}) => name === 'TestCharacters');

		expect(party).toHaveLength(1);
		expect(party[0]).toMatchObject({text: scene.text, tags: ['party'], left: 10, top: 20, height: 200});
	});

	it('takes a free name when the editor has one like it', () => {
		expect(restoredStory(version(), ['Bell']).name).not.toBe('Bell');
	});
});
