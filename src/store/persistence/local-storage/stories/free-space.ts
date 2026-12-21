// Room in a full browser storage (about 5 MB for the whole site, shared by all
// accounts that use this browser): other accounts' stories the database has as
// they are here. They load again when their account logs in. A story with a
// change the database lacks is never removed (util/story-owners.ts).

import {forgetStories, savedStoriesOfOthers} from '../../../../util/story-owners';

/** Whether an error says that the browser's storage is full. */
export function isStorageFull(error: unknown): boolean {
	const name = (error as DOMException | null)?.name;

	return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

function read(key: string): Record<string, unknown> | null {
	try {
		return JSON.parse(window.localStorage.getItem(key) ?? 'null');
	} catch {
		return null;
	}
}

function ids(key: string): string[] {
	return (window.localStorage.getItem(key) ?? '').split(',').filter(Boolean);
}

/** Removes them and says whether there were any. */
export function freeSpace(): boolean {
	const saved = savedStoriesOfOthers();
	const gone = new Set(
		Object.keys(saved).filter(
			id => read(`twine-stories-${id}`)?.lastUpdate === saved[id]
		)
	);

	if (gone.size === 0) {
		return false;
	}

	const passages = ids('twine-passages');
	const left = passages.filter(
		id => !gone.has(read(`twine-passages-${id}`)?.story as string)
	);

	// The lists first: they get shorter, and nothing they still name is missing.
	window.localStorage.setItem('twine-passages', left.join(','));
	window.localStorage.setItem(
		'twine-stories',
		ids('twine-stories').filter(id => !gone.has(id)).join(',')
	);

	const kept = new Set(left);

	for (const id of passages.filter(id => !kept.has(id))) {
		window.localStorage.removeItem(`twine-passages-${id}`);
	}

	for (const id of gone) {
		window.localStorage.removeItem(`twine-stories-${id}`);
	}

	forgetStories([...gone]);
	return true;
}
