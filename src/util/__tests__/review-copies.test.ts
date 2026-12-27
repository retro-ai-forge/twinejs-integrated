import {
	checkedProblems,
	reviewSaved,
	forgetReviewCopy,
	isReviewCopyId,
	lostReviewCopyIds,
	markReviewCopy,
	newReviewCopyId,
	resetReviewCopies,
	reviewCopyIds,
	reviewCopyOf
} from '../review-copies';
import {
	copyStoryImages,
	imagePublicUrl,
	imagesApiBase,
	markImageChanged,
	onImageChanged,
	rewriteImgMacros,
	setOwnerWallet
} from '../twine-images';

const BUCKET = 'https://storage.googleapis.com/thewudlands.firebasestorage.app';
const KEY = 'wudlands-review-copies';

/** What another editor tab does: it changes the stored marks, and this tab hears of it. */
function otherTab(edit: (marks: any) => void, heard = true) {
	const marks = JSON.parse(window.localStorage.getItem(KEY) || '{}');

	edit(marks);
	window.localStorage.setItem(KEY, JSON.stringify(marks));

	if (heard) {
		window.dispatchEvent(new StorageEvent('storage', {key: KEY}));
	}
}

describe('review copies', () => {
	beforeEach(() => {
		window.localStorage.clear();
		resetReviewCopies();
	});

	it('remembers a copy across reloads', () => {
		markReviewCopy('local-1', {owner: '5Owner', storyId: 'story-1', problems: []});
		resetReviewCopies();

		expect(reviewCopyOf('local-1')).toEqual({owner: '5Owner', storyId: 'story-1', problems: []});
		expect(reviewCopyIds('5Owner', 'story-1')).toEqual(['local-1']);
		expect(reviewCopyOf('own-story')).toBeNull();
	});

	it('forgets a copy', () => {
		markReviewCopy('local-1', {owner: '5Owner', storyId: 'story-1', problems: []});
		forgetReviewCopy('local-1');
		resetReviewCopies();

		expect(reviewCopyOf('local-1')).toBeNull();
		expect(reviewCopyIds('5Owner', 'story-1')).toEqual([]);
	});

	it('knows a review copy by its id, its mark lost or not', () => {
		const id = newReviewCopyId();

		expect(id).toMatch(/^review-/);
		expect(newReviewCopyId()).not.toBe(id);
		expect(isReviewCopyId(id)).toBe(true);
		expect(lostReviewCopyIds([id, 'own-story'])).toEqual([id]);

		markReviewCopy(id, {owner: '5Owner', storyId: 'story-1', problems: []});
		expect(lostReviewCopyIds([id, 'own-story'])).toEqual([]);
		// One opened before the ids said so is known by its mark.
		markReviewCopy('old-copy', {owner: '5Owner', storyId: 'story-2', problems: []});
		expect(isReviewCopyId('old-copy')).toBe(true);
		expect(isReviewCopyId('own-story')).toBe(false);
	});

	it.each([true, false])("keeps another tab's marks when it changes one (heard of them: %s)", heard => {
		markReviewCopy('review-a', {owner: '5Owner', storyId: 'a', problems: []});
		otherTab(marks => {
			delete marks['review-a'];
			marks['review-b'] = {owner: '5Owner', storyId: 'b', problems: []};
		}, heard);
		markReviewCopy('review-c', {owner: '5Owner', storyId: 'c', problems: []});

		expect(Object.keys(JSON.parse(window.localStorage.getItem(KEY)!)).sort()).toEqual([
			'review-b',
			'review-c'
		]);
		expect(reviewCopyOf('review-b')).not.toBeNull();
		expect(reviewCopyOf('review-a')).toBeNull();
	});

	it('hears of a copy another tab marked', () => {
		expect(reviewCopyOf('review-b')).toBeNull();
		otherTab(marks => {
			marks['review-b'] = {owner: '5Owner', storyId: 'b', problems: []};
		});
		expect(reviewCopyOf('review-b')).not.toBeNull();
	});

	it('starts empty when storage holds junk', () => {
		window.localStorage.setItem('wudlands-review-copies', '{not json');
		expect(reviewCopyOf('local-1')).toBeNull();

		resetReviewCopies();
		window.localStorage.setItem(
			'wudlands-review-copies',
			JSON.stringify({a: {owner: 5}, b: {owner: '5Owner', storyId: 's'}})
		);
		expect(reviewCopyOf('a')).toBeNull();
		// A record without problems (kept before they were) counts as unchecked.
		expect(reviewCopyOf('b')).toEqual({
			owner: '5Owner',
			storyId: 's',
			problems: checkedProblems(undefined)
		});
		expect(reviewCopyOf('b')!.problems).toHaveLength(1);
	});

	it('keeps the problems of today\'s check until a Save review clears them', () => {
		markReviewCopy('local-1', {
			owner: '5Owner',
			storyId: 'story-1',
			problems: ["Passage 'Start', line 1: <<run>> isn't accepted"]
		});
		resetReviewCopies();
		expect(reviewCopyOf('local-1')!.problems).toEqual([
			"Passage 'Start', line 1: <<run>> isn't accepted"
		]);

		reviewSaved('local-1');
		resetReviewCopies();
		expect(reviewCopyOf('local-1')!.problems).toEqual([]);
	});

	it('keeps whether the saved version has a test party, as each Save review says', () => {
		markReviewCopy('local-1', {
			owner: '5Owner',
			storyId: 'story-1',
			problems: [],
			hasTestParty: true
		});
		resetReviewCopies();
		expect(reviewCopyOf('local-1')!.hasTestParty).toBe(true);

		// An answer without it changes nothing; one with it decides.
		reviewSaved('local-1', 'e1');
		resetReviewCopies();
		expect(reviewCopyOf('local-1')!.hasTestParty).toBe(true);
		reviewSaved('local-1', 'e2', false);
		resetReviewCopies();
		expect(reviewCopyOf('local-1')!.hasTestParty).toBeUndefined();
	});

	it('counts an answer without the check as unchecked', () => {
		expect(checkedProblems(undefined)).toHaveLength(1);
		expect(checkedProblems(null)).toHaveLength(1);
		expect(checkedProblems([1])).toHaveLength(1);
		expect(checkedProblems('x')).toHaveLength(1);
		expect(checkedProblems([])).toEqual([]);
		expect(checkedProblems(['a'])).toEqual(['a']);
	});

	it("shows a copy with the owner's review-stage images", () => {
		setOwnerWallet('5Reviewer');
		markReviewCopy('local-1', {owner: '5Owner', storyId: 'story-1', problems: []});

		expect(imagePublicUrl('local-1', 'gate.jpg')).toBe(
			`${BUCKET}/twine-images/5Owner/review/story-1/gate.jpg`
		);
		expect(imagePublicUrl('local-1', 'gate.jpg', true)).toBe(
			`${BUCKET}/twine-images/5Owner/review/story-1/thumbs/gate.jpg`
		);
		expect(rewriteImgMacros('[img[gate.jpg]]', 'local-1')).toBe(
			`[img[${BUCKET}/twine-images/5Owner/review/story-1/gate.jpg]]`
		);
		// The reviewer's own stories keep their create stage.
		expect(imagePublicUrl('own-story', 'gate.jpg')).toBe(
			`${BUCKET}/twine-images/5Reviewer/create/own-story/gate.jpg`
		);
	});

	it("manages the submission's images, never the reviewer's own", async () => {
		markReviewCopy('review-1', {owner: '5Owner', storyId: 'story-1', problems: []});

		expect(imagesApiBase('review-1')).toBe('/api/auth/twine-reviews/5Owner/story-1/images');
		expect(imagesApiBase('own-story')).toBe('/api/auth/me/twine-stories/own-story/images');
		expect(await copyStoryImages('review-lost', 'own-story')).toBe(false);
	});

	it('gives a changed image a new address for an hour, and says so', () => {
		const heard = jest.fn();
		const stop = onImageChanged(heard);
		const now = jest.spyOn(Date, 'now').mockReturnValue(5000);

		setOwnerWallet('5Author');
		markImageChanged('own-story', 'gate.webp');
		stop();

		const path = `${BUCKET}/twine-images/5Author/create/own-story`;

		expect(heard).toHaveBeenCalledTimes(1);
		expect(imagePublicUrl('own-story', 'gate.webp')).toBe(`${path}/gate.webp?v=5000`);
		expect(imagePublicUrl('own-story', 'gate.webp', true)).toBe(`${path}/thumbs/gate.webp?v=5000`);
		expect(imagePublicUrl('own-story', 'other.webp')).toBe(`${path}/other.webp`);
		now.mockReturnValue(5000 + 60 * 60 * 1000);
		expect(imagePublicUrl('own-story', 'gate.webp')).toBe(`${path}/gate.webp`);
		now.mockRestore();
	});
});
