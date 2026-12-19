import {v4 as uuid} from '@lukeed/uuid';
import {Passage, Story} from '../../store/stories/stories.types';
import {
	cloudStoryToLocal,
	ReviewStory,
	StoredTestCharactersScene
} from '../../store/persistence/cloud-sync/cloud-api';
import {platformStoryFormat} from '../../store/story-formats/defaults';
import {unusedName} from '../../util/unused-name';
import {TEST_CHARACTERS_PASSAGE} from '../../util/wudlands-runtime';

export {TEST_CHARACTERS_PASSAGE};

function finite(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * The submission's TestCharacters scene as a passage of the copy, just as its
 * writer (or the last Save review) left it - text, tags, place and size - kept
 * with the submission beside the checked party. None when none is stored: a
 * story is valid without one, and the copy never adds one.
 */
function testCharactersPassage(
	scene: StoredTestCharactersScene | null | undefined,
	localId: string
): Passage | null {
	if (!scene || typeof scene.text !== 'string') {
		return null;
	}

	return {
		id: uuid(),
		story: localId,
		name: TEST_CHARACTERS_PASSAGE,
		text: scene.text,
		tags: Array.isArray(scene.tags)
			? scene.tags.filter((tag): tag is string => typeof tag === 'string')
			: [],
		left: finite(scene.left, 0),
		top: finite(scene.top, 0),
		width: finite(scene.width, 100),
		height: finite(scene.height, 100),
		highlighted: false,
		selected: false
	};
}

/**
 * A submission as a new local story: its own id, fresh passage ids (the
 * browser stores passages under their ids, so a reviewer who is also the
 * author keeps their working copy intact) and a "Review:" name. It always uses
 * the platform's SugarCube, whatever format the submission names. Its
 * TestCharacters scene, stored apart from the scenes, comes back as it was
 * written, so Test can use it and Save review stores it again.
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
	const scene = testCharactersPassage(cloud.testCharactersScene, localId);

	if (scene && !passages.some(p => p.name === TEST_CHARACTERS_PASSAGE)) {
		passages.push(scene);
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
