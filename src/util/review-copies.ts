// Review copies: a submitted story that a reviewer opened in the editor to
// test-play it (route /review/:owner/:storyId, see routes/review-load).
//
// Each copy gets its own local id, and fresh passage ids, so a reviewer who is
// also the author never overwrites their working copy in this browser. This
// module remembers which local stories are review copies, with the author's
// wallet and the original story id: their images then come from the author's
// frozen review stage, and they are never synced to the cloud or submitted.
//
// The copy's id says what it is (review-..., newReviewCopyId), so it is never
// synced, submitted or duplicated even when its mark is lost, and the server
// refuses to store such an id (backend/routes/stories.py).
//
// The marks are kept in localStorage, which every editor tab shares. The
// Library opens each review in a new tab, so a tab reads the stored marks
// again before it changes one, and drops what it remembers when another tab
// writes: with a copy of its own it wiped other tabs' marks, and a story
// without a mark was uploaded as the reviewer's (until 2026-12-21). Storage
// that can't be read or written only loses the marks after a reload.
//
// A copy also keeps the problems today's story check found in the submission
// when it was opened (backend get_twine_review_story "checkProblems"): it was
// stored as submitted, possibly before a rule existed, so its code may be
// anything. While there are problems the copy isn't published to run - Test,
// Play and Publish to File refuse it (store/use-publishing.ts) - until a Save
// review passes the check on the server and clears them.

import {v4 as uuid} from '@lukeed/uuid';

export interface ReviewCopy {
	owner: string;
	storyId: string;
	problems: string[];
	/** The reviewers' last change this copy knows of (cloud-api.ts ReviewStory.edit). */
	edit?: string;
	/** Its author may still submit again: their 7 days run. */
	authorMayChange?: boolean;
	/** The version saved on the server has a test party: Play on server plays it. */
	hasTestParty?: boolean;
}

const STORAGE_KEY = 'wudlands-review-copies';
const ID_PREFIX = 'review-';

let copies: Record<string, ReviewCopy> | null = null;
/** The last write failed: this tab's marks are newer than the stored ones. */
let unsaved = false;

/** A local id for a new review copy, recognised without its mark. */
export function newReviewCopyId(): string {
	return `${ID_PREFIX}${uuid()}`;
}

/** Whether a local story is a review copy, its mark lost or not. */
export function isReviewCopyId(localId: string): boolean {
	return localId.startsWith(ID_PREFIX) || reviewCopyOf(localId) !== null;
}

/** What the editor says about a copy whose mark is gone. */
export const LOST_REVIEW_COPY =
	'This review copy lost the link to its submission. Open the story again from the Library.';

/** Local ids of review copies nothing links to a submission any more. */
export function lostReviewCopyIds(localIds: string[]): string[] {
	return localIds.filter(
		localId => localId.startsWith(ID_PREFIX) && !reviewCopyOf(localId)
	);
}

function isStoredCopy(value: unknown): value is ReviewCopy {
	const copy = value as ReviewCopy;

	return (
		!!copy && typeof copy.owner === 'string' && typeof copy.storyId === 'string'
	);
}

/**
 * The problems as stored or sent. Anything that isn't a list of texts - a
 * record from before problems were kept, or an answer without the check -
 * counts as unchecked, so the copy stays blocked.
 */
export function checkedProblems(value: unknown): string[] {
	return Array.isArray(value) && value.every(item => typeof item === 'string')
		? value
		: ['This copy has not been checked against today\'s story rules - open it again from the review page.'];
}

/** The fields a mark keeps. */
function kept(copy: ReviewCopy): ReviewCopy {
	return {
		owner: copy.owner,
		storyId: copy.storyId,
		problems: checkedProblems(copy.problems),
		...(typeof copy.edit === 'string' ? {edit: copy.edit} : {}),
		...(copy.authorMayChange === true ? {authorMayChange: true} : {}),
		...(copy.hasTestParty === true ? {hasTestParty: true} : {})
	};
}

function readStored(): Record<string, ReviewCopy> {
	const found: Record<string, ReviewCopy> = {};

	try {
		const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');

		if (stored && typeof stored === 'object') {
			for (const [localId, value] of Object.entries(stored)) {
				if (isStoredCopy(value)) {
					found[localId] = kept(value);
				}
			}
		}
	} catch {
		// Unreadable storage: start empty.
	}

	return found;
}

function all(): Record<string, ReviewCopy> {
	if (!copies) {
		copies = readStored();
	}

	return copies;
}

/** Changes the marks as they are stored now, other tabs' changes included. */
function change(edit: (marks: Record<string, ReviewCopy>) => void): void {
	copies = unsaved ? {...readStored(), ...all()} : readStored();
	edit(copies);

	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(copies));
		unsaved = false;
	} catch {
		// Kept in memory for this session.
		unsaved = true;
	}
}

// Another tab changed the marks (key null: it cleared the storage).
window.addEventListener('storage', event => {
	if (!unsaved && (event.key === STORAGE_KEY || event.key === null)) {
		copies = null;
	}
});

/** The review copy behind a local story id, or null for an ordinary story. */
export function reviewCopyOf(localId: string): ReviewCopy | null {
	return all()[localId] ?? null;
}

export function markReviewCopy(localId: string, copy: ReviewCopy): void {
	change(marks => {
		marks[localId] = kept(copy);
	});
}

/**
 * A Save review passed the server's check: the copy may run again, and knows
 * of the submission's changes up to its own (`edit`).
 */
export function reviewSaved(
	localId: string,
	edit?: string,
	hasTestParty?: boolean
): void {
	change(marks => {
		if (marks[localId]) {
			marks[localId] = kept({
				...marks[localId],
				problems: [],
				edit: edit ?? marks[localId].edit,
				hasTestParty: hasTestParty ?? marks[localId].hasTestParty
			});
		}
	});
}

export function forgetReviewCopy(localId: string): void {
	change(marks => {
		delete marks[localId];
	});
}

/** Local ids of the copies already opened from one submission. */
export function reviewCopyIds(owner: string, storyId: string): string[] {
	return Object.entries(all())
		.filter(([, copy]) => copy.owner === owner && copy.storyId === storyId)
		.map(([localId]) => localId);
}

/** Tests only: read localStorage again on next use. */
export function resetReviewCopies(): void {
	copies = null;
	unsaved = false;
}
