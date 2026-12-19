import {v4 as uuid} from '@lukeed/uuid';
import {Passage, Story} from '../../store/stories/stories.types';
import {
	cloudStoryToLocal,
	ReviewStory
} from '../../store/persistence/cloud-sync/cloud-api';
import {platformStoryFormat} from '../../store/story-formats/defaults';
import {unusedName} from '../../util/unused-name';
import {TEST_CHARACTERS_PASSAGE} from '../../util/wudlands-runtime';

export {TEST_CHARACTERS_PASSAGE};

/**
 * The stored test party as the TestCharacters scene's text: a JSON list, one
 * character per line.
 */
export function testCharactersText(party: Record<string, unknown>[]): string {
	return `[\n${party.map(c => `  ${JSON.stringify(c)}`).join(',\n')}\n]`;
}

type Box = Pick<Passage, 'left' | 'top' | 'width' | 'height'>;

/** The editor's Tall size (the passage toolbar's Size menu) and its grid step. */
const TALL = {width: 100, height: 200};
const GRID_STEP = 25;

/** The platform's scene a run goes to when the engine fails (the story check's name). */
const LAST_RESORT_PASSAGE = 'LastResort';

function overlaps(a: Box, b: Box): boolean {
	return (
		a.left < b.left + b.width &&
		b.left < a.left + a.width &&
		a.top < b.top + b.height &&
		b.top < a.top + a.height
	);
}

/**
 * Where a TestCharacters scene put back from the stored party goes. Submit
 * keeps only the party, not the scene, so a copy can't know where its author
 * had it: Tall, one grid step under LastResort, as the starter template has
 * the platform's scenes down the left side (StoryInit, LastResort,
 * TestCharacters, then Retreat, which may lead on to more scenes). Right of
 * all the scenes, at the top, when another scene is in the way there or the
 * story has no LastResort.
 */
export function testCharactersBox(passages: Box[], lastResort?: Box): Box {
	if (lastResort) {
		const under = {
			left: lastResort.left,
			top: lastResort.top + lastResort.height + GRID_STEP,
			...TALL
		};

		if (!passages.some(p => overlaps(p, under))) {
			return under;
		}
	}

	const right = Math.max(0, ...passages.map(p => p.left + p.width));
	const top = passages.length ? Math.min(...passages.map(p => p.top)) : 0;

	return {left: right + 50, top, ...TALL};
}

/**
 * A submission as a new local story: its own id, fresh passage ids (the
 * browser stores passages under their ids, so a reviewer who is also the
 * author keeps their working copy intact) and a "Review:" name. It always uses
 * the platform's SugarCube, whatever format the submission names. The test
 * party, stored apart from the scenes on submit, comes back as a
 * TestCharacters scene, so Test can use it and Save review stores it again.
 */
export function reviewCopyStory(
	cloud: ReviewStory,
	localId: string,
	takenNames: string[]
): Story {
	const story = cloudStoryToLocal(cloud);
	const passageIds = new Map(story.passages.map(p => [p.id, uuid()]));
	const passages: Passage[] = story.passages.map(passage => ({
		...passage,
		id: passageIds.get(passage.id)!,
		story: localId
	}));
	const party = cloud.testCharacters;

	if (
		Array.isArray(party) &&
		party.length > 0 &&
		!passages.some(p => p.name === TEST_CHARACTERS_PASSAGE)
	) {
		passages.push({
			id: uuid(),
			story: localId,
			name: TEST_CHARACTERS_PASSAGE,
			text: testCharactersText(party),
			tags: [],
			...testCharactersBox(
				passages,
				passages.find(p => p.name === LAST_RESORT_PASSAGE)
			),
			highlighted: false,
			selected: false
		});
	}

	return {
		...story,
		id: localId,
		ifid: uuid().toUpperCase(),
		name: unusedName(`Review: ${story.name}`, takenNames),
		lastUpdate: new Date(),
		storyFormat: platformStoryFormat.name,
		storyFormatVersion: platformStoryFormat.version,
		startPassage: passageIds.get(story.startPassage) ?? '',
		passages
	};
}
