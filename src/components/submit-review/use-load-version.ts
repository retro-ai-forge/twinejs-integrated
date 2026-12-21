import * as React from 'react';
import {
	getStoryVersion,
	storyVersionLoaded
} from '../../store/persistence/cloud-sync/cloud-api';
import {Story} from '../../store/stories';
import {useUndoableStoriesContext} from '../../store/undoable-stories';
import {sameText, versionProps} from '../../util/platform-version';
import {markImageChanged} from '../../util/twine-images';

export interface LoadedVersion {
	/** The editor has the platform's version now. */
	ok: boolean;
	/** For the bar; empty when the author changed their mind. */
	message: string;
}

/**
 * Loads the platform's version of the author's story into the editor: the
 * submission with the reviewers' changes, or the live story (2026-12-21). It
 * overwrites the author's own copy, text and images, so it asks first; no
 * copy of theirs is kept (Undo brings the text back while the page is open).
 */
export function useLoadVersion(story: Story): {
	loading: boolean;
	load: () => Promise<LoadedVersion>;
} {
	const {dispatch} = useUndoableStoriesContext();
	const [loading, setLoading] = React.useState(false);
	const latest = React.useRef(story);

	latest.current = story;

	async function takeOver(): Promise<LoadedVersion> {
		const version = await getStoryVersion(story.id);

		if (!version.ok) {
			return {ok: false, message: `Not loaded - ${version.detail}`};
		}

		const name = version.from === 'live' ? 'live version' : 'reviewed version';
		const images = version.images.length + version.deletedImages.length;
		const same =
			images === 0 &&
			sameText(latest.current, versionProps(latest.current, version));

		if (
			!same &&
			!window.confirm(
				`Load the ${name}? It overwrites your own text` +
					(images > 0 ? ` and ${images} image${images === 1 ? '' : 's'}` : '') +
					'. No copy of yours is kept.'
			)
		) {
			return {ok: false, message: ''};
		}

		// The images first: when that fails, nothing of the text has changed.
		const loaded = await storyVersionLoaded(story.id, version.edit);

		if (!loaded.ok) {
			return {ok: false, message: `Not loaded - ${loaded.detail}`};
		}

		if (same) {
			return {ok: true, message: `Your editor already has the ${name}.`};
		}

		dispatch(
			{
				type: 'updateStory',
				props: versionProps(latest.current, version),
				storyId: story.id
			},
			`Load ${name}`
		);
		[...loaded.images, ...loaded.deletedImages].forEach(image =>
			markImageChanged(story.id, image)
		);

		return {ok: true, message: `The ${name} is loaded.`};
	}

	async function load() {
		setLoading(true);

		try {
			return await takeOver();
		} finally {
			setLoading(false);
		}
	}

	return {load, loading};
}
