// The author's story as the platform has it (backend routes/reviews.py
// get_story_version): a submission a reviewer changed, or the live story. The
// author loads it into the story they are editing; components/submit-review
// offers it.

import {v4 as uuid} from '@lukeed/uuid';
import {
	cloudStoryToLocal,
	ReviewChanges,
	StoredTestCharactersScene,
	StoryVersion
} from '../store/persistence/cloud-sync/cloud-api';
import {Passage, Story} from '../store/stories/stories.types';
import {TEST_CHARACTERS_PASSAGE} from './wudlands-runtime';

function finite(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * The stored TestCharacters scene as a passage of a local story, just as its
 * writer (or the last Save review) left it - text, tags, place and size - kept
 * with the submission beside the checked party. None when none is stored: a
 * story is valid without one, and none is ever added.
 */
export function testCharactersPassage(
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

export type VersionProps = Pick<
	Story,
	'passages' | 'script' | 'startPassage' | 'stylesheet'
>;

/**
 * What loading a version changes in the author's story: its scenes, stylesheet
 * and JavaScript. A scene keeps the id the author's scene of that name has, so
 * open scene editors stay with their scene. The story keeps its name, id and
 * the map's settings.
 */
export function versionProps(story: Story, version: StoryVersion): VersionProps {
	const loaded = cloudStoryToLocal(version);
	const scene = testCharactersPassage(version.testCharactersScene, story.id);
	const found =
		scene && !loaded.passages.some(({name}) => name === scene.name)
			? [...loaded.passages, scene]
			: loaded.passages;
	const own = new Map(story.passages.map(({id, name}) => [name, id]));
	const ids = new Map(found.map(({id, name}) => [id, own.get(name) ?? uuid()]));

	return {
		passages: found.map(passage => ({
			...passage,
			id: ids.get(passage.id)!,
			story: story.id
		})),
		script: loaded.script,
		startPassage: ids.get(loaded.startPassage) ?? '',
		stylesheet: loaded.stylesheet
	};
}

/** Whether a version says the same as the author's story, wherever its scenes lie on the map. */
export function sameText(story: VersionProps, version: VersionProps): boolean {
	const text = ({passages, script, stylesheet}: VersionProps) =>
		JSON.stringify([
			passages
				.map(({name, tags, text}) => [name, text, [...tags].sort()])
				.sort(([a], [b]) => (a < b ? -1 : 1)),
			script,
			stylesheet
		]);

	return text(story) === text(version);
}

const NAMED = 4;

/** What reviewers changed, for the bar: "Cave, Hall and 2 more scenes, 1 image". */
export function changesText({images, scenes}: ReviewChanges): string {
	const more = scenes.length - NAMED;
	const parts = [];

	if (scenes.length > 0) {
		parts.push(
			scenes.slice(0, NAMED).join(', ') +
				(more > 0 ? ` and ${more} more scene${more === 1 ? '' : 's'}` : '')
		);
	}

	if (images.length > 0) {
		parts.push(`${images.length} image${images.length === 1 ? '' : 's'}`);
	}

	return parts.join(', ');
}
