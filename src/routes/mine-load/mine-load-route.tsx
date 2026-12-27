import * as React from 'react';
import {Link, useHistory, useParams} from 'react-router-dom';
import {
	cloudListStories,
	getStoryVersion,
	storyVersionLoaded
} from '../../store/persistence/cloud-sync/cloud-api';
import {useStoriesContext} from '../../store/stories';
import {loadOwnerWallet, markImageChanged} from '../../util/twine-images';
import {restoredStory} from './restored-story';

/** How long the editor's start-up merge may take to bring a cloud story in. */
export const CLOUD_WAIT_MS = 20000;

/**
 * /mine/:storyId - an author's way back into their own story from the Library
 * (2026-12-27), while it waits for review or once it is live:
 *
 * - the editor has it: it opens, as it is (it may be newer than the
 *   submission; its bar offers what reviewers changed);
 * - the author's cloud has it: the editor's start-up merge brings it in, and
 *   it opens then - never a second copy made here;
 * - it is gone from both (deleted in the editor): the platform's version comes
 *   back as the author's own story, its pictures first, under its own id, so it
 *   syncs and is submitted again like before.
 */
export const MineLoadRoute: React.FC = () => {
	const {storyId} = useParams<{storyId: string}>();
	const {dispatch, stories} = useStoriesContext();
	const history = useHistory();
	const [error, setError] = React.useState<string>();
	const [inCloud, setInCloud] = React.useState(false);
	const started = React.useRef(false);
	const latest = React.useRef(stories);
	const here = stories.some(story => story.id === storyId);

	latest.current = stories;

	React.useEffect(() => {
		if (here) {
			history.replace(`/stories/${storyId}`);
		}
	}, [here, history, storyId]);

	React.useEffect(() => {
		if (started.current || here) {
			return;
		}

		started.current = true;

		const isHere = () => latest.current.some(story => story.id === storyId);

		(async () => {
			if (!(await loadOwnerWallet())) {
				setError('Log in on the website first, then open it again from the Library.');
				return;
			}

			const cloud = await cloudListStories();

			if (!cloud) {
				setError("Your stories couldn't be reached. Try again in a moment.");
				return;
			}

			if (isHere()) {
				return;
			}

			if (cloud.some(meta => meta.storyId === storyId)) {
				setInCloud(true);
				return;
			}

			const version = await getStoryVersion(storyId);

			if (!version.ok) {
				setError(`Not opened - ${version.detail}`);
				return;
			}

			// The pictures first: when that fails, no story is made.
			const loaded = await storyVersionLoaded(storyId, version.edit);

			if (!loaded.ok) {
				setError(`Not opened - ${loaded.detail}`);
				return;
			}

			if (isHere()) {
				return;
			}

			dispatch({
				type: 'createStory',
				props: restoredStory(
					version,
					latest.current.map(story => story.name)
				)
			});
			[...loaded.images, ...loaded.deletedImages].forEach(image =>
				markImageChanged(storyId, image)
			);
		})();
	}, [dispatch, here, storyId]);

	React.useEffect(() => {
		if (!inCloud) {
			return;
		}

		const timer = window.setTimeout(
			() => setError('Your story is in your cloud but did not load here. Reload the page.'),
			CLOUD_WAIT_MS
		);

		return () => window.clearTimeout(timer);
	}, [inCloud]);

	return (
		<div style={{padding: '2rem', fontFamily: 'sans-serif'}}>
			{error ? (
				<>
					<p>{error}</p>
					<p>
						<Link to="/">Back to the library</Link>
					</p>
				</>
			) : (
				<p>Opening your story…</p>
			)}
		</div>
	);
};
