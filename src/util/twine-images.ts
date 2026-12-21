// Twine story image references.
//
// Images live in a public Firebase Storage / GCS bucket, keyed by story id.
// They are world-readable, so played games, reviewers and players load them
// straight from the bucket URL. Uploads/deletes go through the backend API,
// which authorises owner-or-admin.
//
// In passage text, authors reference images by bare filename, e.g.
// `[img[desert_dune.jpg]]`. At publish time the filename is rewritten to the
// full public URL (see rewriteImgMacros), so the stored text stays clean.

import {isReviewCopyId, reviewCopyOf} from './review-copies';

const IMAGE_BUCKET = 'thewudlands.firebasestorage.app';

/** Where every story image is served from: the sealed frame loads images only here. */
export const STORY_IMAGES_BASE = `https://storage.googleapis.com/${IMAGE_BUCKET}/`;

// The editor deals with the author's own working images, stored under the
// "create" stage keyed by their wallet: twine-images/{wallet}/create/{id}/.
// (review/served copies are made server-side on submit/deploy.) The one
// exception is a reviewer's copy of a submission (review-copies.ts), which
// shows and changes the author's frozen images: twine-images/{owner}/review/
// {storyId}/ - never a folder of the reviewer's.
const STAGE_CREATE = 'create';
const STAGE_REVIEW = 'review';

// The owner's wallet, cached once from /api/auth/me. Read URLs need it because
// the bucket path is wallet-scoped; uploads/deletes don't (the backend derives
// the wallet from the session). It also says whose stories this editor shows
// (story-owners.ts), and every request for them names it (accountHeaders).
let ownerWallet = '';
let walletPromise: Promise<string> | null = null;

export function getOwnerWallet(): string {
	return ownerWallet;
}

export function setOwnerWallet(wallet: string): void {
	ownerWallet = wallet || '';
}

/**
 * Names the account whose stories this editor shows, on every request for them.
 * The login is shared by all tabs: when another account logged in meanwhile,
 * the server refuses (412) instead of taking the story for that one.
 */
export function accountHeaders(): Record<string, string> {
	return ownerWallet ? {'X-Wudlands-Account': ownerWallet} : {};
}

/** Fetches and caches the authenticated wallet once. Empty string if signed out. */
export function loadOwnerWallet(): Promise<string> {
	if (!walletPromise) {
		walletPromise = fetch('/api/auth/me', {credentials: 'include'})
			.then(res => (res.ok ? res.json() : null))
			.then(data => {
				ownerWallet = (data && data.address) || '';
				return ownerWallet;
			})
			.catch(() => {
				ownerWallet = '';
				return '';
			});
	}

	return walletPromise;
}

// Browsers keep a public bucket image for an hour, so one uploaded again under
// its name would look unchanged. For that hour its address carries the time of
// the change; every editor tab reads it (localStorage).
const CHANGED_KEY = 'wudlands-changed-images';
const CACHED_MS = 60 * 60 * 1000;
const CHANGED_EVENT = 'wudlands-image-changed';

let changed: Record<string, number> | null = null;

function changedImages(): Record<string, number> {
	if (!changed) {
		changed = {};

		try {
			const stored = JSON.parse(
				window.localStorage.getItem(CHANGED_KEY) || '{}'
			);

			for (const [path, time] of Object.entries(stored ?? {})) {
				if (typeof time === 'number' && time > Date.now() - CACHED_MS) {
					changed[path] = time;
				}
			}
		} catch {
			// Unreadable storage: start empty.
		}
	}

	return changed;
}

window.addEventListener('storage', event => {
	if (event.key === CHANGED_KEY || event.key === null) {
		changed = null;
		window.dispatchEvent(new Event(CHANGED_EVENT));
	}
});

/** An image was uploaded or deleted: its address changes for an hour. */
export function markImageChanged(storyId: string, filename: string): void {
	changed = null;
	changedImages()[imagePath(storyId, filename)] = Date.now();

	try {
		window.localStorage.setItem(CHANGED_KEY, JSON.stringify(changed));
	} catch {
		// Kept in memory for this session.
	}

	window.dispatchEvent(new Event(CHANGED_EVENT));
}

/** Calls back whenever an image changed; returns the way to stop. */
export function onImageChanged(callback: () => void): () => void {
	window.addEventListener(CHANGED_EVENT, callback);

	return () => window.removeEventListener(CHANGED_EVENT, callback);
}

function imageFolder(storyId: string): string {
	const review = reviewCopyOf(storyId);

	return review
		? `twine-images/${review.owner}/${STAGE_REVIEW}/${review.storyId}`
		: `twine-images/${ownerWallet}/${STAGE_CREATE}/${storyId}`;
}

function imagePath(storyId: string, filename: string): string {
	return `${imageFolder(storyId)}/${filename}`;
}

/**
 * Public URL for a story image (or its thumbnail): the create stage of the
 * signed-in author, or for a review copy the owner's review stage.
 */
export function imagePublicUrl(
	storyId: string,
	filename: string,
	thumb = false
): string {
	const path = thumb
		? `${imageFolder(storyId)}/thumbs/${filename}`
		: imagePath(storyId, filename);
	const time = changedImages()[imagePath(storyId, filename)];
	const version = time && time > Date.now() - CACHED_MS ? `?v=${time}` : '';

	return `${STORY_IMAGES_BASE}${encodeURI(path)}${version}`;
}

/**
 * Backend endpoint for managing a story's images (list/upload/delete): for a
 * review copy the submission's, stored under its author's wallet and story id.
 */
export function imagesApiBase(storyId: string): string {
	const review = reviewCopyOf(storyId);

	return review
		? `/api/auth/twine-reviews/${encodeURIComponent(
				review.owner
			)}/${encodeURIComponent(review.storyId)}/images`
		: `/api/auth/me/twine-stories/${encodeURIComponent(storyId)}/images`;
}

/**
 * Copies a story's working images to another story (the editor's Duplicate:
 * the copy has a new id, so a folder of its own that starts empty). Resolves
 * to whether it worked; signed out or offline it fails quietly, as the copy
 * then has nothing to show in the cloud either. A reviewer's copy of a
 * submission is never the source: its images are the author's.
 */
export async function copyStoryImages(
	fromStoryId: string,
	toStoryId: string
): Promise<boolean> {
	if (isReviewCopyId(fromStoryId)) {
		return false;
	}

	try {
		const res = await fetch(
			`${imagesApiBase(toStoryId)}/copy-from/${encodeURIComponent(fromStoryId)}`,
			{method: 'POST', credentials: 'include', headers: accountHeaders()}
		);

		return res.ok;
	} catch {
		return false;
	}
}

// Matches the opening of a Twee image macro up to its first `]`, capturing the
// source segment. Handles `[img[src]]`, `[img[src][link]]` and `[img[title|src]]`
// variants by matching only `[img[ ... ]` and leaving any trailing `[...]` and
// the closing `]` untouched.
const IMG_MACRO_OPEN = /\[img\[([^[\]]+?)\]/g;

function sourceFromSegment(segment: string): string {
	// For `title|src`, the source is the last pipe-delimited part.
	const parts = segment.split('|');
	return parts[parts.length - 1].trim();
}

function isExternal(src: string): boolean {
	return /^(https?:)?\/\//i.test(src) || src.startsWith('data:');
}

/**
 * Rewrites bare image filenames in passage text to full public bucket URLs.
 * Already-absolute URLs (http(s):// or data:) are left as-is.
 */
export function rewriteImgMacros(text: string, storyId: string): string {
	return text.replace(IMG_MACRO_OPEN, (whole, segment: string) => {
		const src = sourceFromSegment(segment);

		if (isExternal(src)) {
			return whole;
		}

		const parts = segment.split('|');
		parts[parts.length - 1] = imagePublicUrl(storyId, src);
		return `[img[${parts.join('|')}]`;
	});
}

/**
 * Returns the filename of the first bucket-stored image referenced in the text,
 * or null if there is none (external URLs are ignored - they have no thumbnail).
 */
export function firstImageName(text: string): string | null {
	IMG_MACRO_OPEN.lastIndex = 0;
	const match = IMG_MACRO_OPEN.exec(text);

	if (!match) {
		return null;
	}

	const src = sourceFromSegment(match[1]);
	return isExternal(src) ? null : src;
}
