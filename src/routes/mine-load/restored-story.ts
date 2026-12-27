import {v4 as uuid} from '@lukeed/uuid';
import {
	cloudStoryToLocal,
	StoryVersion
} from '../../store/persistence/cloud-sync/cloud-api';
import {Story} from '../../store/stories/stories.types';
import {testCharactersPassage} from '../../util/platform-version';
import {unusedName} from '../../util/unused-name';

/**
 * The platform's version of an author's story - the waiting submission with
 * the reviewers' changes, or the live story - as the author's own story again,
 * for when it is gone from their editor. It keeps the story's id and IFID, so
 * it syncs to the author's cloud and is submitted again like before; its
 * TestCharacters scene comes back as last stored. Its scenes get fresh ids:
 * a reviewer's copy in this browser may hold the stored ones.
 */
export function restoredStory(version: StoryVersion, takenNames: string[]): Story {
	const story = cloudStoryToLocal(version);
	const scene = testCharactersPassage(version.testCharactersScene, story.id);
	const found =
		scene && !story.passages.some(({name}) => name === scene.name)
			? [...story.passages, scene]
			: story.passages;
	const ids = new Map(found.map(({id}) => [id, uuid()]));

	return {
		...story,
		name: unusedName(story.name, takenNames),
		// Newer than the cloud's (which has none): the editor saves it there.
		lastUpdate: new Date(),
		startPassage: ids.get(story.startPassage) ?? '',
		passages: found.map(passage => ({
			...passage,
			id: ids.get(passage.id)!,
			story: story.id
		}))
	};
}
