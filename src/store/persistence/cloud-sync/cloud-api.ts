import {Passage, Story} from '../../stories/stories.types';
import {isReviewCopyId} from '../../../util/review-copies';
import {editorPage} from '../../../util/story-owners';
import {accountHeaders} from '../../../util/twine-images';

export interface CloudStoryMeta {
	storyId: string;
	ifid: string;
	name: string;
	lastUpdate: string;
	sizeBytes?: number;
}

export interface CloudStoryFull extends CloudStoryMeta {
	storyData: Record<string, unknown>;
	passages: Passage[];
}

function storyToPayload(story: Story): CloudStoryFull {
	return {
		storyId: story.id,
		ifid: story.ifid,
		name: story.name,
		lastUpdate: story.lastUpdate
			? story.lastUpdate.toISOString()
			: new Date().toISOString(),
		storyData: {
			storyFormat: story.storyFormat,
			storyFormatVersion: story.storyFormatVersion,
			startPassage: story.startPassage,
			stylesheet: story.stylesheet,
			script: story.script,
			tags: story.tags,
			tagColors: story.tagColors,
			snapToGrid: story.snapToGrid,
			zoom: story.zoom
		},
		passages: story.passages.map(p => ({
			id: p.id,
			name: p.name,
			text: p.text,
			tags: p.tags,
			left: p.left,
			top: p.top,
			width: p.width,
			height: p.height,
			story: p.story,
			highlighted: false,
			selected: false
		}))
	};
}

export function cloudStoryToLocal(cloud: CloudStoryFull): Story {
	const data = cloud.storyData || {};
	return {
		id: cloud.storyId,
		ifid: cloud.ifid,
		name: cloud.name,
		lastUpdate: cloud.lastUpdate
			? new Date(cloud.lastUpdate)
			: new Date(),
		storyFormat: (data.storyFormat as string) || '',
		storyFormatVersion: (data.storyFormatVersion as string) || '',
		startPassage: (data.startPassage as string) || '',
		stylesheet: (data.stylesheet as string) || '',
		script: (data.script as string) || '',
		tags: (data.tags as string[]) || [],
		tagColors: (data.tagColors as Record<string, any>) || {},
		snapToGrid: (data.snapToGrid as boolean) ?? true,
		zoom: (data.zoom as number) || 1,
		selected: false,
		passages: (cloud.passages || []).map(p => ({
			id: p.id,
			name: p.name,
			text: p.text,
			tags: p.tags || [],
			left: p.left || 0,
			top: p.top || 0,
			width: p.width || 100,
			height: p.height || 100,
			story: p.story || cloud.storyId,
			highlighted: false,
			selected: false
		}))
	};
}

const API_BASE = '/api/auth/me/twine-stories';

async function apiFetch<T>(
	path: string,
	options?: RequestInit
): Promise<T | null> {
	try {
		const res = await fetch(`${API_BASE}${path}`, {
			credentials: 'include',
			...options,
			headers: {...accountHeaders(), ...options?.headers}
		});
		if (res.status === 401) return null;
		if (res.status === 412) {
			// Another account logged in: its stories, not this one's.
			editorPage.reload();
			return null;
		}
		if (!res.ok) {
			console.warn(`[cloud-sync] ${res.status} ${res.statusText} for ${path}`);
			return null;
		}
		return res.json();
	} catch (err) {
		console.warn('[cloud-sync] fetch error:', err);
		return null;
	}
}

export async function cloudListStories(): Promise<CloudStoryMeta[] | null> {
	return apiFetch<CloudStoryMeta[]>('');
}

export async function cloudGetStory(
	storyId: string
): Promise<CloudStoryFull | null> {
	return apiFetch<CloudStoryFull>(`/${encodeURIComponent(storyId)}`);
}

export async function cloudSaveStory(
	story: Story
): Promise<{ok: boolean; storyId: string; sizeBytes: number} | null> {
	// A reviewer's copy is another author's story: never the reviewer's own.
	if (isReviewCopyId(story.id)) {
		return null;
	}

	const payload = storyToPayload(story);
	return apiFetch(`/${encodeURIComponent(story.id)}`, {
		method: 'PUT',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify(payload)
	});
}

export async function cloudDeleteStory(
	storyId: string
): Promise<{ok: boolean} | null> {
	return apiFetch(`/${encodeURIComponent(storyId)}`, {method: 'DELETE'});
}

/**
 * A submission's TestCharacters scene as its writer (or the last Save review)
 * left it: stored apart from the scenes, beside the checked test party.
 */
export interface StoredTestCharactersScene {
	text: string;
	tags: string[];
	left: number;
	top: number;
	width: number;
	height: number;
}

/**
 * What reviewers changed in a waiting submission: scenes by name, pictures by
 * file name. `edit` names the last change; a save that replaces it knowingly
 * sends it back.
 */
export interface ReviewChanges {
	edit: string;
	scenes: string[];
	images: string[];
}

/** The author's story as the platform has it: the waiting submission, or the live story. */
export interface StoryVersion extends CloudStoryFull {
	from: 'submission' | 'live';
	testCharactersScene?: StoredTestCharactersScene | null;
	/** Images the author's working copy lacks or has otherwise. */
	images: string[];
	/** Images of the author's working copy a reviewer deleted. */
	deletedImages: string[];
	edit: string | null;
}

export type Answer<T> = ({ok: true} & T) | {ok: false; detail: string};

async function versionFetch<T>(
	path: string,
	options?: RequestInit
): Promise<Answer<T>> {
	try {
		const res = await fetch(`${API_BASE}${path}`, {
			credentials: 'include',
			...options,
			headers: {...accountHeaders(), ...options?.headers}
		});
		const data = await res.json().catch(() => ({}));

		return res.ok
			? {...data, ok: true}
			: {ok: false, detail: data.detail || `error ${res.status}`};
	} catch {
		return {ok: false, detail: 'network error'};
	}
}

/** Reads the author's story as the platform has it. Changes nothing. */
export async function getStoryVersion(
	storyId: string
): Promise<Answer<StoryVersion>> {
	return versionFetch(`/${encodeURIComponent(storyId)}/version`);
}

/**
 * The author takes that version over: its images overwrite those of their
 * working copy, and the next submit doesn't ask about the reviewers' changes
 * in it.
 */
export async function storyVersionLoaded(
	storyId: string,
	edit: string | null
): Promise<Answer<{images: string[]; deletedImages: string[]}>> {
	return versionFetch(`/${encodeURIComponent(storyId)}/version-loaded`, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify({edit})
	});
}

/**
 * A submission as the review endpoint sends it: the story, plus its
 * TestCharacters scene as written (null when it has none).
 */
export interface ReviewStory extends CloudStoryFull {
	testCharactersScene?: StoredTestCharactersScene | null;
	/**
	 * Today's story check on the submission, which was stored as submitted -
	 * possibly before a rule existed. Empty when it passes.
	 */
	checkProblems?: string[];
	/** The reviewers' last change when it was opened; Save review sends it back. */
	edit?: string | null;
	/** Its author's 7 days are over: only reviewers change it now. */
	graceOver?: boolean;
	/** It has a test party: the review bar's Play on server plays it. */
	hasTestParty?: boolean;
}

export type ReviewStoryResult =
	| {ok: true; story: ReviewStory}
	| {ok: false; status: number};

/**
 * A submission's frozen review copy, for a reviewer to open in the editor
 * (reviewer or admin only). `status` is the HTTP status on failure, 0 when the
 * request itself failed.
 */
export async function reviewGetStory(
	owner: string,
	storyId: string
): Promise<ReviewStoryResult> {
	try {
		const res = await fetch(
			`/api/auth/twine-reviews/${encodeURIComponent(
				owner
			)}/${encodeURIComponent(storyId)}/story`,
			{credentials: 'include'}
		);

		if (!res.ok) {
			return {ok: false, status: res.status};
		}

		return {ok: true, story: await res.json()};
	} catch {
		return {ok: false, status: 0};
	}
}

export interface ReviewSaveResult {
	/** True when the edit was saved; false when the checks refused it. */
	ok: boolean;
	/** The HTTP status; 0 when the request itself failed. */
	status: number;
	errors?: string[];
	warnings?: string[];
	/** The server's reason when the request was refused (403, 404, 409...). */
	detail?: string;
	/** This save, for the next one's `baseEdit`. */
	edit?: string;
	/** Not saved: another reviewer changed these since the copy was opened. */
	reviewChanges?: ReviewChanges;
	/** Saved: the saved version has a test party, to play on the server. */
	hasTestParty?: boolean;
}

/**
 * Saves a reviewer's edits of a review copy back to the submission (reviewer
 * or admin only, while it waits for review). The server runs the submit checks
 * and keeps the submission the author's: its id, name and IFID. `baseEdit`:
 * the reviewers' last change the copy knows of; `replaceReviewEdit`: another
 * reviewer's change this save replaces knowingly.
 */
export async function reviewSaveStory(
	owner: string,
	storyId: string,
	story: Story,
	edits: {baseEdit: string | null; replaceReviewEdit?: string}
): Promise<ReviewSaveResult> {
	try {
		const res = await fetch(
			`/api/auth/twine-reviews/${encodeURIComponent(
				owner
			)}/${encodeURIComponent(storyId)}`,
			{
				method: 'PUT',
				credentials: 'include',
				headers: {'Content-Type': 'application/json'},
				body: JSON.stringify({...storyToPayload(story), ...edits})
			}
		);
		const data = await res.json().catch(() => ({}));

		if (!res.ok) {
			return {ok: false, status: res.status, detail: data.detail};
		}

		return {
			ok: data.ok === true,
			status: res.status,
			errors: data.errors,
			warnings: data.warnings,
			edit: data.edit,
			reviewChanges: data.reviewChanges,
			hasTestParty: data.hasTestParty
		};
	} catch {
		return {ok: false, status: 0};
	}
}
