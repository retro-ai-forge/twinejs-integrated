import * as React from 'react';
import {
	IconAlertTriangle,
	IconCheck,
	IconDeviceFloppy,
	IconSend,
	IconX
} from '@tabler/icons';
import {Story} from '../../store/stories';
import {
	cloudSaveStory,
	ReviewChanges,
	reviewSaveStory,
	ReviewSaveResult
} from '../../store/persistence/cloud-sync/cloud-api';
import {platformStoryFormat} from '../../store/story-formats/defaults';
import {changesText} from '../../util/platform-version';
import {accountHeaders} from '../../util/twine-images';
import {
	isReviewCopyId,
	LOST_REVIEW_COPY,
	reviewCopyOf,
	reviewSaved
} from '../../util/review-copies';
import {
	isTutorialEditor,
	reportTutorialResult,
	tutorialStep
} from '../../util/tutorial-editor';
import {useLoadVersion} from './use-load-version';
import './submit-review-banner.css';

export interface SubmitReviewBannerProps {
	story: Story;
}

type SubmitState =
	| 'idle'
	| 'saving'
	| 'submitting'
	| 'submitted'
	| 'warnings'
	| 'reviewerEdited'
	| 'rejected'
	| 'error';

interface SubmitResult {
	errors?: string[];
	warnings?: string[];
	errorMessage?: string;
}

// Rough time the server spends copying images into the review stage, so the
// progress bar feels proportional. Freezing is sequential in the backend at
// very roughly this per-image, e.g. 20 images ≈ 10s, 40 ≈ 20s. The bar only
// ever *completes* when the real request resolves — this just paces it.
const MS_PER_IMAGE = 500;
const MIN_ESTIMATE_MS = 2000;

// Distinct bucket-stored images referenced in the story, used only to size the
// progress estimate. External URLs and data: URIs aren't frozen, so skip them.
function countStoryImages(story: Story): number {
	const re = /\[img\[([^[\]]+?)\]/g;
	const seen = new Set<string>();

	for (const passage of story.passages) {
		re.lastIndex = 0;

		let match: RegExpExecArray | null;

		while ((match = re.exec(passage.text)) !== null) {
			const src = match[1].split('|').pop()!.trim();

			if (src && !/^(https?:)?\/\//i.test(src) && !src.startsWith('data:')) {
				seen.add(src);
			}
		}
	}

	return seen.size;
}

function shortWallet(wallet: string): string {
	return wallet.length > 14 ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : wallet;
}

/** The author's submission as the server has it (GET .../submission, or the submit's answer). */
export interface Submission {
	owner: string;
	storyId: string;
	submitted: boolean;
	/** A TestCharacters scene is stored with it, and so its checked party. */
	hasTestParty: boolean;
	/** Its 7 days of grace are over: the author can no longer change it. */
	graceOver: boolean;
	/** When those 7 days end (UTC ISO time), for the bar's "5 days left". */
	graceEnds: string | null;
	/** The caller may play it on the server: its author in the 7 days, or a reviewer. */
	mayTest: boolean;
	/** What reviewers changed in it that its author hasn't loaded. */
	reviewChanges: ReviewChanges | null;
	/** The story is live: its author can load that version, and never submits it again. */
	live: boolean;
}

/**
 * While the story waits for review: a test run of the submitted copy on the
 * server, in a new tab (the app's tale page, /tale/test/{owner}/{storyId}),
 * played by its test party as players would get it. Its author plays it only
 * in the 7 days of grace, while they may still change it; after them only the
 * reviewers do (the bar's own line says the 7 days are over). Without a test
 * party there is none, and the bar says how to add one.
 */
export const PlayOnServer: React.FC<{submission: Submission | null}> = ({
	submission
}) => {
	if (!submission || !submission.submitted || !submission.mayTest) {
		return null;
	}

	if (!submission.hasTestParty) {
		return (
			<span className="submit-review-format-note">
				{submission.graceOver
					? 'No test party: add a TestCharacters scene with Save review to play it on the server'
					: 'Add a TestCharacters scene and resubmit to play it on the server'}
			</span>
		);
	}

	return (
		<a
			className="submit-review-btn submit-review-play"
			href={`/tale/test/${encodeURIComponent(submission.owner)}/${encodeURIComponent(
				submission.storyId
			)}`}
			target="_blank"
			rel="noopener noreferrer"
		>
			Play on server ↗
		</a>
	);
};

/**
 * The time a submission may still be submitted again, short: "5 days left",
 * in its last day "13 hours left", in its last hour "20 minutes left".
 */
export function timeLeft(ms: number): string {
	const minute = 60 * 1000;
	const hour = 60 * minute;
	const day = 24 * hour;
	const [count, unit] =
		ms >= day
			? [Math.round(ms / day), 'day']
			: ms >= hour
			? [Math.ceil(ms / hour), 'hour']
			: [Math.max(1, Math.ceil(ms / minute)), 'minute'];

	return `${count} ${unit}${count === 1 ? '' : 's'} left`;
}

/**
 * The bar's progress while the server works: it ramps to 95% over an
 * estimate, then holds until the answer, which takes it to 100% and away.
 */
function useProgressRamp() {
	const [showing, setShowing] = React.useState(false);
	const [progress, setProgress] = React.useState(0);
	const ramp = React.useRef<number>();

	React.useEffect(
		() => () => {
			if (ramp.current) {
				cancelAnimationFrame(ramp.current);
			}
		},
		[]
	);

	function start(estimateMs: number) {
		setProgress(0);
		setShowing(true);

		const begun = performance.now();
		const tick = () => {
			const pct = Math.min(95, ((performance.now() - begun) / estimateMs) * 95);

			setProgress(pct);

			if (pct < 95) {
				ramp.current = requestAnimationFrame(tick);
			}
		};

		ramp.current = requestAnimationFrame(tick);
	}

	function finish() {
		if (ramp.current) {
			cancelAnimationFrame(ramp.current);
		}

		setProgress(100);
		window.setTimeout(() => setShowing(false), 400);
	}

	return {showing, progress, start, finish};
}

/** The small bar inside the pill, with its percentage. */
const ProgressMini: React.FC<{progress: number}> = ({progress}) => (
	<>
		<span
			className="submit-freeze-barmini"
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(progress)}
		>
			<span className="submit-freeze-fillmini" style={{width: `${progress}%`}} />
		</span>
		<span className="submit-freeze-pctmini">{Math.round(progress)}%</span>
	</>
);

/** Now, again every minute while `active`: the countdown never needs seconds. */
function useMinuteClock(active: boolean): number {
	const [now, setNow] = React.useState(() => Date.now());

	React.useEffect(() => {
		if (!active) {
			return;
		}

		setNow(Date.now());

		const timer = window.setInterval(() => setNow(Date.now()), 60 * 1000);

		return () => window.clearInterval(timer);
	}, [active]);

	return now;
}

/**
 * The submit bar, or for a reviewer's copy of a submission (opened through
 * /review/...) the review bar: the copy is never synced or submitted, but
 * "Save review" stores the reviewer's edits in the submission.
 */
export const SubmitReviewBanner: React.FC<SubmitReviewBannerProps> = props => {
	const review = reviewCopyOf(props.story.id);

	if (review) {
		return (
			<ReviewSaveBanner
				story={props.story}
				owner={review.owner}
				storyId={review.storyId}
			/>
		);
	}

	// Never a story to submit, also without its mark.
	if (isReviewCopyId(props.story.id)) {
		return (
			<div className="submit-review-banner submit-review-error">
				<IconX size={16} />
				<span>{LOST_REVIEW_COPY}</span>
			</div>
		);
	}

	if (isTutorialEditor()) {
		return <TutorialCheckBanner {...props} />;
	}

	return <SubmitBanner {...props} />;
};

type CheckState = 'idle' | 'checking' | 'passed' | 'warnings' | 'rejected' | 'error';

/** What a step check answered, for the bar (the tutorial page shows the details). */
function stepLine(tutorial: {passed?: boolean; credited?: boolean}): string {
	return tutorial.passed
		? tutorial.credited
			? 'Step done'
			: 'Still passes'
		: 'Not yet - see the tutorial';
}

/**
 * The bar in the tutorial page's editor (/twine/?tutorial=1): "Tutorial check"
 * saves the story to the cloud and runs the submit check on it
 * (POST /me/twine-stories/{id}/check), which stores nothing - no review entry,
 * no wallet needed. A real submit happens only in the full editor.
 */
export const TutorialCheckBanner: React.FC<SubmitReviewBannerProps> = ({story}) => {
	const [state, setState] = React.useState<CheckState>('idle');
	const [result, setResult] = React.useState<SubmitResult>({});
	// The answer of a step check (the tutorial page showed which step).
	const [stepAnswer, setStepAnswer] = React.useState<string | null>(null);

	async function handleCheck() {
		setStepAnswer(null);
		setResult({});
		setState('checking');

		try {
			const saved = await cloudSaveStory(story);

			if (!saved) {
				setResult({errorMessage: 'Cloud save failed - log in first'});
				setState('error');
				return;
			}

			// The step the tutorial page shows: the server runs that step's check.
			const step = tutorialStep();
			const res = await fetch(
				`/api/auth/me/twine-stories/${encodeURIComponent(story.id)}/check`,
				{
					method: 'POST',
					credentials: 'include',
					headers: {
						...accountHeaders(),
						...(step ? {'Content-Type': 'application/json'} : {})
					},
					...(step ? {body: JSON.stringify(step)} : {})
				}
			);
			const data = await res.json().catch(() => ({}));

			if (data.tutorial) {
				reportTutorialResult(data.tutorial);
				setStepAnswer(stepLine(data.tutorial));
			}

			if (res.status === 401) {
				setResult({errorMessage: 'Log in first'});
				setState('error');
			} else if (data.ok === true) {
				const warnings: string[] = data.warnings || [];

				setResult({warnings});
				setState(warnings.length > 0 ? 'warnings' : 'passed');
			} else if (data.ok === false) {
				setResult({errors: data.errors || [], warnings: data.warnings || []});
				setState('rejected');
			} else {
				setResult({errorMessage: data.detail || 'Check failed'});
				setState('error');
			}
		} catch {
			setResult({errorMessage: 'Network error'});
			setState('error');
		}
	}

	const count = (items?: string[]) => (items ? items.length : 0);
	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
	const details = (result.errors || [])
		.concat((result.warnings || []).map(w => `⚠ ${w}`))
		.join('\n');
	const bannerClass =
		state === 'passed'
			? 'submit-review-banner submit-review-submitted'
			: state === 'warnings'
			? 'submit-review-banner submit-review-warn'
			: state === 'rejected' || state === 'error'
			? 'submit-review-banner submit-review-error'
			: 'submit-review-banner';

	return (
		<div className={bannerClass}>
			{state === 'passed' ? (
				<IconCheck size={16} />
			) : state === 'warnings' ? (
				<IconAlertTriangle size={16} />
			) : state === 'rejected' || state === 'error' ? (
				<IconX size={16} />
			) : (
				<IconSend size={16} />
			)}
			<span>
				{stepAnswer && (state === 'passed' || state === 'rejected')
					? stepAnswer
					: state === 'passed'
					? 'Passes the story check'
					: state === 'warnings'
					? `Passes with ${plural(count(result.warnings), 'warning')}`
					: state === 'rejected'
					? `Not yet - ${plural(count(result.errors), 'problem')}`
					: state === 'error'
					? result.errorMessage || 'Check failed'
					: story.name}
			</span>
			{(state === 'warnings' || state === 'rejected') && !stepAnswer && (
				<button
					className="submit-review-btn submit-review-btn-details"
					onClick={() => alert(details)}
				>
					Details
				</button>
			)}
			<button
				className="submit-review-btn"
				onClick={handleCheck}
				disabled={state === 'checking'}
			>
				{state === 'checking' ? 'Checking…' : 'Quest check'}
			</button>
		</div>
	);
};

type ReviewSaveState =
	| 'idle'
	| 'saved'
	| 'warnings'
	| 'reviewerEdited'
	| 'rejected'
	| 'error';

/**
 * A reviewer's bar on a review copy. "Save review" sends the copy, with the
 * reviewer's login, to PUT /twine-reviews/{owner}/{storyId}: the server checks
 * it like a submit and stores it in the submission, which Approve then
 * publishes. When another reviewer changed scenes since the copy was opened,
 * the bar says which and asks before the save replaces them. Only the editor makes this request - the story's own code runs in
 * a sealed frame without the login (util/replace-dom.ts).
 */
const ReviewSaveBanner: React.FC<{
	story: Story;
	owner: string;
	storyId: string;
}> = ({story, owner, storyId}) => {
	const [state, setState] = React.useState<ReviewSaveState>('idle');
	const [result, setResult] = React.useState<ReviewSaveResult>({
		ok: false,
		status: 0
	});
	// Today's story check on the submission as opened: while there are
	// problems, Test and Play refuse the copy (store/use-publishing.ts).
	const [problems, setProblems] = React.useState<string[]>(
		() => reviewCopyOf(story.id)?.problems ?? []
	);
	// While a save runs the bar shows its progress, as a submit does, instead
	// of the opening words; the answer then sets its colour.
	const saving = useProgressRamp();
	// The version saved on the server has a test party: Play on server plays
	// it (the saved one, not unsaved edits in this copy).
	const [hasParty, setHasParty] = React.useState(
		() => reviewCopyOf(story.id)?.hasTestParty === true
	);

	async function handleSave(replaceReviewEdit?: string) {
		// The server checks the story as on a submit; no images are copied.
		saving.start(MIN_ESTIMATE_MS);

		let saved: ReviewSaveResult;

		try {
			saved = await reviewSaveStory(owner, storyId, story, {
				baseEdit: reviewCopyOf(story.id)?.edit ?? null,
				replaceReviewEdit
			});
		} finally {
			saving.finish();
		}

		setResult(saved);

		if (saved.ok) {
			// The server checked the saved copy: it may run now.
			reviewSaved(story.id, saved.edit, saved.hasTestParty);
			setProblems([]);

			if (typeof saved.hasTestParty === 'boolean') {
				setHasParty(saved.hasTestParty);
			}
			setState(saved.warnings && saved.warnings.length > 0 ? 'warnings' : 'saved');
		} else if (saved.reviewChanges) {
			setState('reviewerEdited');
		} else if (saved.status === 200) {
			setState('rejected');
		} else {
			setState('error');
		}
	}

	const details = (result.errors || [])
		.concat((result.warnings || []).map(w => `⚠ ${w}`))
		.join('\n');
	const count = (items?: string[]) => (items ? items.length : 0);
	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

	const authorMayChange = reviewCopyOf(story.id)?.authorMayChange === true;
	const unchecked = state === 'idle' && problems.length > 0;
	const bannerClass =
		state === 'saved'
			? 'submit-review-banner submit-review-submitted'
			: state === 'rejected' || state === 'error' || unchecked
			? 'submit-review-banner submit-review-error'
			: 'submit-review-banner submit-review-warn';

	if (saving.showing) {
		return (
			<div className="submit-review-banner">
				<IconDeviceFloppy size={16} />
				<span>Saving review…</span>
				<ProgressMini progress={saving.progress} />
			</div>
		);
	}

	return (
		<div className={bannerClass}>
			{state === 'saved' ? (
				<IconCheck size={16} />
			) : state === 'rejected' || state === 'error' || unchecked ? (
				<IconX size={16} />
			) : (
				<IconAlertTriangle size={16} />
			)}
			<span>
				{state === 'reviewerEdited' && result.reviewChanges
					? `Not saved: yours would replace another reviewer's changes to ${changesText(
							{...result.reviewChanges, images: []}
						)}`
					: state === 'saved'
					? authorMayChange
						? 'Review saved - its author is told, and may still submit again'
						: 'Review saved - Approve publishes this version'
					: state === 'warnings'
					? `Review saved with ${plural(count(result.warnings), 'warning')}`
					: state === 'rejected'
					? `Not saved - ${plural(count(result.errors), 'error')}`
					: state === 'error'
					? result.status === 0
						? 'Not saved - network error'
						: `Not saved - ${result.detail || `error ${result.status}`}`
					: unchecked
					? `Fails today's story check - ${plural(problems.length, 'problem')}. Test and Play stay off until a Save review passes.`
					: `Review copy of a submission by ${shortWallet(owner)}. Never synced; Save review stores your edits in the submission.${
							authorMayChange ? ' Its author may still submit again.' : ''
						}`}
			</span>
			{unchecked && (
				<button
					className="submit-review-btn submit-review-btn-details"
					onClick={() => alert(problems.join('\n'))}
				>
					Details
				</button>
			)}
			{(state === 'warnings' || state === 'rejected') && (
				<button
					className="submit-review-btn submit-review-btn-details"
					onClick={() => alert(details)}
				>
					Details
				</button>
			)}
			<button
				className="submit-review-btn"
				onClick={() =>
					handleSave(
						state === 'reviewerEdited' ? result.reviewChanges?.edit : undefined
					)
				}
			>
				{state === 'reviewerEdited' ? 'Save mine anyway' : 'Save review'}
			</button>
			{hasParty ? (
				<a
					className="submit-review-btn submit-review-play"
					href={`/tale/test/${encodeURIComponent(owner)}/${encodeURIComponent(
						storyId
					)}`}
					target="_blank"
					rel="noopener noreferrer"
					title="Plays the version saved on the server"
				>
					Play on server ↗
				</a>
			) : (
				<span className="submit-review-format-note">
					No test party: add TestCharacters and Save review
				</span>
			)}
		</div>
	);
};

const SubmitBanner: React.FC<SubmitReviewBannerProps> = ({story}) => {
	const [state, setState] = React.useState<SubmitState>('idle');
	const [result, setResult] = React.useState<SubmitResult>({});
	// Blocking: the bar's progress replaces it until the submit has an answer.
	const freezing = useProgressRamp();
	const [imageCount, setImageCount] = React.useState(0);
	const [submission, setSubmission] = React.useState<Submission | null>(null);
	const [notice, setNotice] = React.useState('');
	const {load, loading} = useLoadVersion(story);

	// Whether the story waits for review, until when it may be submitted again,
	// or is live: the bar then offers Submit again and Play on server, and to
	// load what reviewers changed or the live version. Read again after a
	// refused submit (409), which says the 7 days ran out or it went live.
	const loadSubmission = React.useCallback(
		(isCancelled: () => boolean = () => false) => {
			if (typeof fetch !== 'function') {
				return;
			}

			fetch(
				`/api/auth/me/twine-stories/${encodeURIComponent(story.id)}/submission`,
				{credentials: 'include', headers: accountHeaders()}
			)
				.then(res => (res.ok ? res.json() : null))
				.then(data => {
					if (!isCancelled() && data && typeof data.owner === 'string') {
						setSubmission({
							owner: data.owner,
							storyId: story.id,
							submitted: data.submitted === true,
							hasTestParty: data.hasTestParty === true,
							graceOver: data.graceOver === true,
							graceEnds: typeof data.graceEnds === 'string' ? data.graceEnds : null,
							mayTest: data.mayTest === true,
							reviewChanges: data.reviewChanges ?? null,
							live: data.live === true
						});
					}
				})
				.catch(() => {});
		},
		[story.id]
	);

	React.useEffect(() => {
		let cancelled = false;

		loadSubmission(() => cancelled);

		return () => {
			cancelled = true;
		};
	}, [loadSubmission]);

	// The server accepts only the platform's SugarCube (the app's backend/story_rules/).
	const formatLabel = `${platformStoryFormat.name} ${platformStoryFormat.version}`;
	const isSugarCube =
		story.storyFormat === platformStoryFormat.name &&
		story.storyFormatVersion === platformStoryFormat.version;

	// The estimate grows with the images the server copies to the review stage.
	function startProgress(count: number) {
		setImageCount(count);
		freezing.start(Math.max(MIN_ESTIMATE_MS, count * MS_PER_IMAGE));
	}

	async function handleLoad() {
		const {message, ok} = await load();

		setNotice(message);

		if (ok) {
			setSubmission(was => was && {...was, reviewChanges: null});
			setState('idle');
		}
	}

	async function handleSubmit(replaceReviewEdit?: string) {
		setNotice('');

		if (!isSugarCube) {
			setResult({
				errorMessage: `Only ${formatLabel} stories can be submitted - choose it under Story > Details`
			});
			setState('error');
			return;
		}

		setResult({});
		startProgress(countStoryImages(story));

		try {
			setState('saving');

			const saveResult = await cloudSaveStory(story);

			if (!saveResult) {
				setResult({errorMessage: 'Cloud save failed — login with wallet'});
				setState('error');
				return;
			}

			setState('submitting');

			const res = await fetch(
				`/api/auth/me/twine-stories/${story.id}/submit`,
				{
					method: 'POST',
					credentials: 'include',
					headers: {'Content-Type': 'application/json', ...accountHeaders()},
					body: JSON.stringify({replaceReviewEdit})
				}
			);
			const data = await res.json().catch(() => ({}));

			if (data.reviewChanges) {
				// Nothing was submitted: a reviewer changed the submitted version.
				setSubmission(
					was => was && {...was, reviewChanges: data.reviewChanges}
				);
				setState('reviewerEdited');
			} else if (data.ok === false) {
				setResult({
					errors: data.errors || [],
					warnings: data.warnings || []
				});
				setState('rejected');
			} else if (data.ok) {
				const warnings: string[] = data.warnings || [];

				if (typeof data.owner === 'string') {
					// A submit starts the 7 days of grace again: its author may play it.
					setSubmission({
						owner: data.owner,
						storyId: story.id,
						submitted: true,
						hasTestParty: data.hasTestParty === true,
						graceOver: false,
						graceEnds: typeof data.graceEnds === 'string' ? data.graceEnds : null,
						mayTest: true,
						reviewChanges: null,
						live: false
					});
				}

				if (warnings.length > 0) {
					setResult({warnings});
					setState('warnings');
				} else {
					setState('submitted');
				}
			} else if (res.status === 401) {
				setResult({errorMessage: 'Connect wallet first'});
				setState('error');
			} else {
				setResult({errorMessage: data.detail || 'Submit failed'});
				setState('error');

				if (res.status === 409) {
					// The 7 days ran out, or it went live: the bar follows.
					loadSubmission();
				}
			}
		} catch {
			setResult({errorMessage: 'Network error'});
			setState('error');
		} finally {
			freezing.finish();
		}
	}

	const bannerClass =
		state === 'submitted'
			? 'submit-review-banner submit-review-submitted'
			: state === 'warnings' || state === 'reviewerEdited'
			? 'submit-review-banner submit-review-warn'
			: state === 'rejected' || state === 'error'
			? 'submit-review-banner submit-review-error'
			: 'submit-review-banner';

	const isWorking = state === 'saving' || state === 'submitting' || loading;
	const changes = submission?.reviewChanges ?? null;
	const live = submission?.live === true;
	// Waiting for review: in its 7 days it may be submitted again, after them
	// the server refuses a submit (also when they run out while this is open).
	const waiting = submission?.submitted === true;
	const graceEnd = submission?.graceEnds ? Date.parse(submission.graceEnds) : NaN;
	const now = useMinuteClock(waiting && !Number.isNaN(graceEnd));
	const graceOver =
		waiting && (submission!.graceOver || (!Number.isNaN(graceEnd) && now >= graceEnd));
	const left =
		waiting && !graceOver && !Number.isNaN(graceEnd) ? timeLeft(graceEnd - now) : null;
	// Always there while a submit can go through, also right after one.
	const submitButton = !live && !graceOver && (
		<button
			className="submit-review-btn"
			onClick={() => handleSubmit()}
			disabled={isWorking}
		>
			{state === 'saving'
				? 'Saving…'
				: state === 'submitting'
				? 'Submitting…'
				: waiting
				? 'Submit again'
				: 'Submit for review'}
		</button>
	);
	const loadButton = (changes || live) && (
		<button
			className="submit-review-btn"
			onClick={handleLoad}
			disabled={isWorking}
		>
			{loading ? 'Loading…' : live ? 'Load live version' : 'Load their version'}
		</button>
	);

	return (
		<div className={bannerClass}>
			{state === 'submitted' ? (
				<>
					<IconCheck size={16} />
					<span>Submitted for review{left ? ` · ${left}` : ''}</span>
					{submitButton}
					<PlayOnServer submission={submission} />
				</>
			) : state === 'warnings' ? (
				<>
					<IconAlertTriangle size={16} />
					<span>
						Submitted with {result.warnings?.length} warning
						{result.warnings && result.warnings.length !== 1 ? 's' : ''}
					</span>
					<button
						className="submit-review-btn submit-review-btn-details"
						onClick={() => alert((result.warnings || []).join('\n'))}
					>
						Details
					</button>
					{submitButton}
					<PlayOnServer submission={submission} />
				</>
			) : state === 'reviewerEdited' && changes ? (
				<>
					<IconAlertTriangle size={16} />
					<span>
						{notice ||
							`Not submitted: yours would replace a reviewer's changes to ${changesText(
								changes
							)}`}
					</span>
					{loadButton}
					<button
						className="submit-review-btn"
						onClick={() => handleSubmit(changes.edit)}
						disabled={isWorking}
					>
						Submit mine anyway
					</button>
				</>
			) : state === 'rejected' ? (
				<>
					<IconX size={16} />
					<span>
						Rejected — {result.errors?.length} error
						{result.errors && result.errors.length !== 1 ? 's' : ''}
					</span>
					<button
						className="submit-review-btn submit-review-btn-details"
						onClick={() =>
							alert(
								(result.errors || [])
									.concat(
										(result.warnings || []).map(w => `⚠ ${w}`)
									)
									.join('\n')
							)
						}
					>
						Details
					</button>
					<button
						className="submit-review-btn"
						onClick={() => setState('idle')}
					>
						Retry
					</button>
				</>
			) : state === 'error' ? (
				<>
					<IconX size={16} />
					<span>{result.errorMessage || 'Submit failed'}</span>
					<button
						className="submit-review-btn"
						onClick={() => setState('idle')}
					>
						Retry
					</button>
				</>
			) : freezing.showing ? (
				<>
					<IconSend size={16} />
					<span>
						{imageCount > 0
							? `Freezing ${imageCount} image${
									imageCount === 1 ? '' : 's'
							  }…`
							: 'Submitting…'}
					</span>
					<ProgressMini progress={freezing.progress} />
				</>
			) : (
				<>
					<IconSend size={16} />
					<span>
						{notice ||
							(changes
								? `A reviewer changed ${changesText(changes)}${
										graceOver ? ' · it waits for the reviewers' : ''
								  }`
								: live
								? 'This story is live. Changes go out as a duplicate.'
								: graceOver
								? 'The 7 days of grace are over: it waits for the reviewers'
								: waiting
								? `Waiting for review${left ? ` · ${left}` : ''}`
								: story.name)}
					</span>
					{loadButton}
					{!isSugarCube && !graceOver && (
						<span className="submit-review-format-note">
							({formatLabel} only)
						</span>
					)}
					{submitButton}
					<PlayOnServer submission={submission} />
				</>
			)}
		</div>
	);
};
