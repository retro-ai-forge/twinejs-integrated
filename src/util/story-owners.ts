// Whose story is whose in this browser (2026-12-21). The editor keeps every
// story in localStorage, which all accounts that use this browser share: until
// then each login got them all, and they were saved to the database as its own.
//
// Now each story has a note with the account it belongs to, and the editor
// loads only the stories of the account that is logged in (storiesToShow, from
// StateLoader). The others stay where they are, untouched, until their account
// logs in again.
//
// - A story written without a login has no note: the next account that logs in
//   gets it.
// - A login that ran out: the stories of the account the editor showed last
//   stay in view, so nothing seems lost, and what changes is saved at its next
//   login. The site's Log out forgets that account (app/lib/editorAccount.ts),
//   and only the stories without a note are shown.
// - A story without a note that another account has in the database (every
//   story from before the notes) is ANOTHERS: hidden until its account logs in.
// - `saved` is the change the database has. When the browser's storage is full,
//   another account's stories saved like that make room
//   (local-storage/stories/free-space.ts); they load again at its login.
//
// The server refuses another account's story too (backend/routes/stories.py),
// and every request names the account shown (accountHeaders in twine-images.ts).

import {Story} from '../store/stories/stories.types';
import {accountHeaders, getOwnerWallet} from './twine-images';

const OWNERS_KEY = 'wudlands-story-owners';
/** The account whose stories the editor showed last. The site's Log out removes it. */
const ACCOUNT_KEY = 'wudlands-editor-account';
/** The site's own note of who is logged in (app/lib/signIn.ts). */
const SITE_ACCOUNT_KEY = 'player_address';
/** In place of an account: somebody else's, the server doesn't say whose. */
const ANOTHERS = 'another account';

interface StoryNote {
	account: string;
	/** When the story was changed that the database has (its lastUpdate). */
	saved?: string;
}

type Notes = Record<string, StoryNote>;

/** The account whose stories are shown; '' without a login. */
let shownAccount = '';
let hiddenStories = 0;

// Always read and written as stored: every editor tab shares the notes.
function readNotes(): Notes {
	const notes: Notes = {};

	try {
		const stored = JSON.parse(window.localStorage.getItem(OWNERS_KEY) || '{}');

		for (const [id, value] of Object.entries(stored ?? {})) {
			const note = value as StoryNote;

			if (note && typeof note.account === 'string') {
				notes[id] = {
					account: note.account,
					...(typeof note.saved === 'string' ? {saved: note.saved} : {})
				};
			}
		}
	} catch {
		// Unreadable storage: every story counts as written without a login.
	}

	return notes;
}

function changeNotes(edit: (notes: Notes) => void): void {
	const notes = readNotes();

	edit(notes);

	try {
		window.localStorage.setItem(OWNERS_KEY, JSON.stringify(notes));
	} catch {
		// A story without its note is sorted again at the next start.
	}
}

function lastAccount(): string {
	try {
		return window.localStorage.getItem(ACCOUNT_KEY) || '';
	} catch {
		return '';
	}
}

/** Of these stories: which the account has in the database, and which only another has. */
async function whose(
	ids: string[]
): Promise<{mine: string[]; others: string[]} | null> {
	try {
		const res = await fetch('/api/auth/me/twine-stories/whose', {
			method: 'POST',
			credentials: 'include',
			headers: {'Content-Type': 'application/json', ...accountHeaders()},
			body: JSON.stringify({ids})
		});
		const answer = res.ok ? await res.json() : null;

		return Array.isArray(answer?.mine) && Array.isArray(answer?.others)
			? answer
			: null;
	} catch {
		return null;
	}
}

/** Gives the stories that don't say whose they are to the account logged in. */
async function sortStories(stories: Story[], account: string): Promise<void> {
	const notes = readNotes();
	const unsorted = stories
		.map(({id}) => id)
		.filter(id => !notes[id] || notes[id].account === ANOTHERS);

	if (unsorted.length === 0) {
		return;
	}

	const answer = await whose(unsorted);

	// No answer: they stay as they are, and are asked about at the next start.
	if (!answer) {
		return;
	}

	changeNotes(now => {
		for (const id of unsorted) {
			if (answer.mine.includes(id)) {
				now[id] = {account};
			} else if (answer.others.includes(id)) {
				now[id] = {account: ANOTHERS};
			} else if (!now[id]) {
				now[id] = {account};
			}
		}
	});
}

/**
 * Of the stories in this browser, those to show: the logged-in account's, or
 * without a login those of the account shown last, and those that are nobody's
 * yet. Needs the wallet (loadOwnerWallet).
 */
export async function storiesToShow(stories: Story[]): Promise<Story[]> {
	const wallet = getOwnerWallet();

	shownAccount = wallet || lastAccount();

	if (wallet) {
		try {
			window.localStorage.setItem(ACCOUNT_KEY, wallet);
		} catch {
			// Without it a login that ran out shows only stories without a note.
		}

		await sortStories(stories, wallet);
	}

	const notes = readNotes();
	const shown = stories.filter(
		({id}) => !notes[id] || notes[id].account === shownAccount
	);

	hiddenStories = stories.length - shown.length;
	return shown;
}

/** Nobody's stories are shown, but accounts have some in this browser: after a Log out. */
export function storiesWaitForLogin(): boolean {
	return !shownAccount && hiddenStories > 0;
}

/** Whether a story in this browser belongs to an account that isn't shown. */
export function isAnothersStory(storyId: string): boolean {
	const note = readNotes()[storyId];

	return !!note && note.account !== shownAccount;
}

/** A story was made here: it belongs to the account shown, if any. */
export function noteNewStory(storyId: string): void {
	if (shownAccount) {
		changeNotes(notes => {
			notes[storyId] = {account: shownAccount};
		});
	}
}

/** The database has the story as it was at `lastUpdate`, for the logged-in account. */
export function noteStorySaved(storyId: string, lastUpdate?: Date): void {
	const account = getOwnerWallet();

	if (account) {
		changeNotes(notes => {
			notes[storyId] = {
				account,
				...(lastUpdate ? {saved: lastUpdate.toISOString()} : {})
			};
		});
	}
}

export function forgetStories(storyIds: string[]): void {
	changeNotes(notes => {
		for (const id of storyIds) {
			delete notes[id];
		}
	});
}

/** Other accounts' stories the database has: {story id: the change it has}. */
export function savedStoriesOfOthers(): Record<string, string> {
	const saved: Record<string, string> = {};

	for (const [id, note] of Object.entries(readNotes())) {
		if (note.saved && note.account !== shownAccount) {
			saved[id] = note.saved;
		}
	}

	return saved;
}

/**
 * Leaves a story's page when that story isn't shown (its account logged out,
 * another one logged in): the editor then opens its list. Call before the
 * routes are there.
 */
export function leaveHiddenStory(shown: Story[]): void {
	const [, id] = /^#\/stories\/([^/?]+)/.exec(window.location.hash) ?? [];

	if (id && !shown.some(story => story.id === decodeURIComponent(id))) {
		window.location.hash = '#/';
	}
}

/** Loads the editor again, for the account that is logged in now. */
export const editorPage = {
	reload: () => window.location.reload()
};

/**
 * Loads the editor again when somebody logs in or out on the site, in this or
 * another tab (the login is shared by all of them). Every change is in the
 * browser's storage already. Returns the way to stop.
 */
export function watchAccount(): () => void {
	const listener = (event: StorageEvent) => {
		const loggedOut = event.key === ACCOUNT_KEY && !event.newValue;
		const loggedIn =
			(event.key === ACCOUNT_KEY || event.key === SITE_ACCOUNT_KEY) &&
			!!event.newValue &&
			event.newValue !== getOwnerWallet();

		if (loggedOut || loggedIn) {
			editorPage.reload();
		}
	};

	window.addEventListener('storage', listener);
	return () => window.removeEventListener('storage', listener);
}
