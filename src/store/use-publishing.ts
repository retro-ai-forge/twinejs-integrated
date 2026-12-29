import * as React from 'react';
import {
	publishArchive,
	publishStory,
	publishStoryWithFormat,
	PublishOptions
} from '../util/publish';
import {usePrefsContext} from './prefs';
import {
	formatWithNameAndVersion,
	loadFormatProperties,
	useStoryFormatsContext
} from './story-formats';
import {storyWithId, useStoriesContext} from './stories';
import {getAppInfo} from '../util/app-info';
import {
	isReviewCopyId,
	LOST_REVIEW_COPY,
	reviewCopyOf
} from '../util/review-copies';
import {checkTestParty} from '../util/test-party';

/**
 * A review copy whose submission fails today's story check doesn't run: its
 * code was never checked against the current rules (util/review-copies.ts).
 * Nor does one that lost the link to its submission, and so the check's answer.
 */
export function refuseUncheckedReviewCopy(storyId: string): void {
	const copy = reviewCopyOf(storyId);

	if (!copy && isReviewCopyId(storyId)) {
		throw new Error(LOST_REVIEW_COPY);
	}

	const problems = copy?.problems ?? [];

	if (problems.length > 0) {
		const more =
			problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';

		throw new Error(
			`This submission fails today's story check, so it doesn't run until ` +
				`a Save review passes: ${problems[0]}${more}. Proof still shows its text.`
		);
	}
}

export interface StoryPublishOptions
	extends Omit<PublishOptions, 'party' | 'editorChecks'> {
	/**
	 * Play with the story's test party (Test, Run here, Play): the server checks
	 * the TestCharacters scene first and publishing fails with its problems
	 * (util/test-party.ts). Its skill checks offer [✓] and [✗] (`editorChecks`).
	 */
	withTestParty?: boolean;
}

export interface UsePublishingProps {
	proofStory: (storyId: string) => Promise<string>;
	publishArchive: (storyIds?: string[]) => Promise<string>;
	publishStory: (
		storyId: string,
		publishOptions?: StoryPublishOptions
	) => Promise<string>;
	publishStoryData: (storyId: string) => string;
}

/**
 * A React hook to publish stories from context. You probably want to use
 * `useStoryLaunch` instead--this is for doing the actual binding of the story
 * and story format.
 */
export function usePublishing(): UsePublishingProps {
	// As little logic as possible should live here--instead it should be in
	// util/publish.ts.

	const {prefs} = usePrefsContext();
	const {dispatch: storyFormatsDispatch, formats} = useStoryFormatsContext();
	const {stories} = useStoriesContext();

	return {
		publishArchive: React.useCallback(
			async () => publishArchive(stories, getAppInfo()),
			[stories]
		),
		proofStory: React.useCallback(
			async storyId => {
				const story = storyWithId(stories, storyId);
				const format = formatWithNameAndVersion(
					formats,
					prefs.proofingFormat.name,
					prefs.proofingFormat.version
				);
				const formatProperties = await loadFormatProperties(format)(
					storyFormatsDispatch
				);

				if (!formatProperties) {
					throw new Error(`Couldn't load story format properties`);
				}

				return publishStoryWithFormat(
					story,
					formatProperties.source,
					getAppInfo()
				);
			},
			[
				formats,
				prefs.proofingFormat.name,
				prefs.proofingFormat.version,
				stories,
				storyFormatsDispatch
			]
		),
		publishStory: React.useCallback(
			async (storyId, {withTestParty, ...publishOptions} = {}) => {
				refuseUncheckedReviewCopy(storyId);

				const story = storyWithId(stories, storyId);
				const party = withTestParty ? await checkTestParty(story) : undefined;
				const format = formatWithNameAndVersion(
					formats,
					story.storyFormat,
					story.storyFormatVersion
				);
				const formatProperties = await loadFormatProperties(format)(
					storyFormatsDispatch
				);

				if (!formatProperties) {
					throw new Error(`Couldn't load story format properties`);
				}

				return publishStoryWithFormat(
					story,
					formatProperties.source,
					getAppInfo(),
					// The story runs in the editor's own frame (Test, Run here, Play):
					// its checks offer [✓] and [✗], as nothing rolls here.
					{...publishOptions, party, editorChecks: withTestParty}
				);
			},
			[formats, stories, storyFormatsDispatch]
		),
		publishStoryData: React.useCallback(
			(storyId: string) => {
				const story = storyWithId(stories, storyId);

				return publishStory(story, getAppInfo(), {startOptional: true});
			},
			[stories]
		)
	};
}
