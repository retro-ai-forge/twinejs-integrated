import {v4 as uuid} from '@lukeed/uuid';
import {Passage, Story} from '../../store/stories/stories.types';
import {
	cloudStoryToLocal,
	ReviewStory
} from '../../store/persistence/cloud-sync/cloud-api';
import {platformStoryFormat} from '../../store/story-formats/defaults';
import {testCharactersPassage} from '../../util/platform-version';
import {unusedName} from '../../util/unused-name';
import {TEST_CHARACTERS_PASSAGE} from '../../util/wudlands-runtime';

export {TEST_CHARACTERS_PASSAGE};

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
