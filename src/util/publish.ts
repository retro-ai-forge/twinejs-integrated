import escape from 'lodash/escape';
import {Passage, Story} from '../store/stories';
import {AppInfo} from './app-info';
import {i18n} from './i18n';
import {isReviewCopyId} from './review-copies';
import {rewriteImgMacros} from './twine-images';
import {
	TEST_CHARACTERS_PASSAGE,
	TestParty,
	wudlandsScript,
	wudlandsStylesheet
} from './wudlands-runtime';

export interface PublishOptions {
	/**
	 * Options that will be passed as-is to the format in the `options` attribute
	 * of the published `<tw-storydata>` tag.
	 */
	formatOptions?: string;

	/**
	 * ID of the passage to start the story at. This overrides what is set at the
	 * story level.
	 */
	startId?: string;

	/**
	 * If true, publishing will proceed even if the story has no starting passage
	 * set and one wasn't set manually.
	 */
	startOptional?: boolean;

	/**
	 * The story's test party, checked by the server (util/test-party.ts): the
	 * TestCharacters scene is left out - it is data, never a scene - and the
	 * party is put into $char and $lead (wudlands-runtime.ts testPartyScript).
	 */
	party?: TestParty;

	/**
	 * Only the story's own stylesheet and script, without the Wudlands layers
	 * (wudlands-runtime.ts): for archives, which are imported again, never
	 * played.
	 */
	bare?: boolean;

	/**
	 * The editor's own Test, Run here and Play: a skill check gets [✓] and [✗]
	 * after its button, leading to its success and failure scenes, since nothing
	 * rolls in the editor (wudlands-runtime.ts EDITOR_CHECKS_SCRIPT). Never for
	 * the engine, where the server rolls.
	 */
	editorChecks?: boolean;
}

/**
 * Returns a filename for an archive file.
 */
export function archiveFilename() {
	const timestamp = new Date().toLocaleString().replace(/[/:\\]/g, '.');

	return i18n.t('store.archiveFilename', {timestamp});
}

/**
 * Publishes an archive of stories, e.g. all stories in one file with no story
 * format binding. Without review copies: imported again, another author's story
 * would be an ordinary one of the reviewer's.
 */
export function publishArchive(stories: Story[], appInfo: AppInfo) {
	const own = stories.filter(story => !isReviewCopyId(story.id));

	return own.reduce((output, story) => {
		// Force publishing even if there is no start point set.

		return (
			output +
			publishStory(story, appInfo, {startOptional: true, bare: true}) +
			'\n\n'
		);
	}, '');
}

/**
 * Publishes a passage to an HTML fragment. This takes a id argument because
 * passages are numbered sequentially in published stories, not with a UUID.
 */
export function publishPassage(passage: Passage, localId: number) {
	return (
		`<tw-passagedata pid="${escape(localId.toString())}" ` +
		`name="${escape(passage.name)}" ` +
		`tags="${escape(passage.tags.join(' '))}" ` +
		`position="${passage.left},${passage.top}" ` +
		`size="${passage.width},${passage.height}">` +
		`${escape(rewriteImgMacros(passage.text, passage.story))}</tw-passagedata>`
	);
}

/**
 * Does a "naked" publish of a story -- creating an HTML representation of it,
 * but without any story format binding.
 */
export function publishStory(
	story: Story,
	appInfo: AppInfo,
	{formatOptions, startId, startOptional, party, bare, editorChecks}: PublishOptions = {}
) {
	startId = startId ?? story.startPassage;

	const passages = party
		? story.passages.filter(p => p.name !== TEST_CHARACTERS_PASSAGE)
		: story.passages;

	// Verify that the start passage exists.

	if (!startOptional) {
		if (!startId) {
			throw new Error(
				'There is no starting point set for this story and none was set manually.'
			);
		}

		if (!passages.find(p => p.id === startId)) {
			if (story.passages.find(p => p.id === startId)) {
				throw new Error(
					`${TEST_CHARACTERS_PASSAGE} holds the test party, not a scene: start from another scene.`
				);
			}

			throw new Error(
				'The passage set as starting point for this story does not exist.'
			);
		}
	}

	// The id of the start passage as it is published (*not* a UUID).

	let startLocalId;
	let passageData = '';

	passages.forEach((p, index) => {
		passageData += publishPassage(p, index + 1);

		if (p.id === startId) {
			startLocalId = index + 1;
		}
	});

	const tagData = Object.keys(story.tagColors).reduce(
		(result, tag) =>
			result +
			`<tw-tag name="${escape(tag)}" color="${escape(
				story.tagColors[tag]
			)}"></tw-tag>`,
		''
	);

	return (
		`<tw-storydata name="${escape(story.name)}" ` +
		`startnode="${startLocalId || ''}" ` +
		`creator="${escape(appInfo.name)}" ` +
		`creator-version="${escape(appInfo.version)}" ` +
		`format="${escape(story.storyFormat)}" ` +
		`format-version="${escape(story.storyFormatVersion)}" ` +
		`ifid="${escape(story.ifid)}" ` +
		`options="${escape(formatOptions)}" ` +
		`tags="${escape(story.tags.join(' '))}" ` +
		`zoom="${escape(story.zoom.toString())}" hidden>` +
		`<style role="stylesheet" id="twine-user-stylesheet" ` +
		`type="text/twine-css">` +
		(bare ? story.stylesheet : wudlandsStylesheet(story.stylesheet)) +
		`</style>` +
		`<script role="script" id="twine-user-script" ` +
		`type="text/twine-javascript">` +
		(bare ? story.script : wudlandsScript(story.script, party, editorChecks)) +
		`</script>` +
		tagData +
		passageData +
		`</tw-storydata>`
	);
}

/**
 * Publishes a story and binds it to the source of a story format.
 */
export function publishStoryWithFormat(
	story: Story,
	formatSource: string,
	appInfo: AppInfo,
	{formatOptions, startId, party, editorChecks}: PublishOptions = {}
) {
	if (!formatSource) {
		throw new Error('Story format source cannot be empty.');
	}

	let output = formatSource;

	// We use function replacements to protect the data from accidental
	// interactions with the special string replacement patterns.

	output = output.replace(/{{STORY_NAME}}/g, () => escape(story.name));
	output = output.replace(/{{STORY_DATA}}/g, () =>
		publishStory(story, appInfo, {formatOptions, startId, party, editorChecks})
	);

	return output;
}
