import {fakeStory} from '../../test-util';
import {
	editorPage,
	forgetStories,
	isAnothersStory,
	leaveHiddenStory,
	noteNewStory,
	noteStorySaved,
	savedStoriesOfOthers,
	storiesToShow,
	storiesWaitForLogin,
	watchAccount
} from '../story-owners';
import {setOwnerWallet} from '../twine-images';

// Two accounts in one browser: each sees and saves only its own stories.

const NOTES = 'wudlands-story-owners';
const stories = ['a1', 'b1', 'new'].map(id => ({...fakeStory(), id}));
let fetchMock: jest.Mock;

function notes() {
	return JSON.parse(window.localStorage.getItem(NOTES) ?? '{}');
}

/** The server knows these stories; any others are nobody's yet. */
function database(owners: Record<string, string>) {
	fetchMock = jest.fn((url: string, options: any) => {
		const me = options.headers['X-Wudlands-Account'];
		const {ids} = JSON.parse(options.body);
		const known = ids.filter((id: string) => owners[id]);

		return Promise.resolve({
			ok: true,
			json: async () => ({
				mine: known.filter((id: string) => owners[id] === me),
				others: known.filter((id: string) => owners[id] !== me)
			})
		});
	});
	(global as any).fetch = fetchMock;
}

async function shownFor(wallet: string, all = stories) {
	setOwnerWallet(wallet);
	return (await storiesToShow(all)).map(({id}) => id);
}

beforeEach(() => {
	window.localStorage.clear();
	database({a1: '5A', b1: '5B'});
});

afterEach(() => setOwnerWallet(''));

describe('storiesToShow', () => {
	it("sorts a browser's old stories by who has them in the database", async () => {
		// The first to log in gets its own and the one nobody has.
		expect(await shownFor('5A')).toEqual(['a1', 'new']);
		expect(await shownFor('5B')).toEqual(['b1']);
		expect(await shownFor('5A')).toEqual(['a1', 'new']);
	});

	it('asks the server only about stories without a note', async () => {
		await shownFor('5A');
		await shownFor('5B');
		fetchMock.mockClear();
		expect(await shownFor('5A')).toEqual(['a1', 'new']);
		expect(await shownFor('5B')).toEqual(['b1']);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('gives a story nobody has any more to no other account', async () => {
		await shownFor('5A'); // b1 is hidden: another account's
		database({a1: '5A'}); // 5B's copy is gone
		expect(await shownFor('5A')).toEqual(['a1', 'new']);
		expect(isAnothersStory('b1')).toBe(true);
	});

	it('shows unsorted stories, and gives them to nobody, while the server is away', async () => {
		(global as any).fetch = jest.fn(() => Promise.reject(new Error('offline')));
		expect(await shownFor('5A')).toEqual(['a1', 'b1', 'new']);
		expect(notes()).toEqual({});
		database({a1: '5A', b1: '5B'});
		expect(await shownFor('5A')).toEqual(['a1', 'new']);
	});

	it('keeps showing the last account when its login ran out', async () => {
		await shownFor('5A');
		expect(await shownFor('')).toEqual(['a1', 'new']);
		expect(storiesWaitForLogin()).toBe(false);
		// What is made now is that account's too.
		noteNewStory('later');
		expect(notes().later).toEqual({account: '5A'});
	});

	it("shows only nobody's stories after a real Log out, and the next login gets them", async () => {
		await shownFor('5A');
		window.localStorage.removeItem('wudlands-editor-account');
		const all = [...stories, {...fakeStory(), id: 'offline'}];

		expect(await shownFor('', all)).toEqual(['offline']);
		expect(storiesWaitForLogin()).toBe(true);
		noteNewStory('offline');
		expect(notes().offline).toBeUndefined();
		expect(await shownFor('5B', all)).toEqual(['b1', 'offline']);
	});

	it('survives notes it cannot read', async () => {
		window.localStorage.setItem(NOTES, '{broken');
		expect(await shownFor('')).toEqual(['a1', 'b1', 'new']);
		window.localStorage.setItem(NOTES, '{"a1": 5, "b1": null}');
		expect(await shownFor('')).toEqual(['a1', 'b1', 'new']);
	});
});

describe('what the database has', () => {
	it("lists other accounts' saved stories, never the shown account's", async () => {
		const changed = new Date('2026-12-21T10:00:00Z');

		await shownFor('5A');
		noteStorySaved('a1', changed);
		expect(savedStoriesOfOthers()).toEqual({});
		await shownFor('5B');
		expect(savedStoriesOfOthers()).toEqual({a1: changed.toISOString()});
		forgetStories(['a1']);
		expect(savedStoriesOfOthers()).toEqual({});
	});

	it('notes nothing as saved without a login', async () => {
		await shownFor('');
		noteStorySaved('a1', new Date());
		expect(notes()).toEqual({});
	});
});

describe('leaveHiddenStory', () => {
	afterEach(() => (window.location.hash = ''));

	it("goes to the list from a hidden story's pages only", () => {
		for (const [hash, after] of [
			['#/stories/b1', '#/'],
			['#/stories/b1/test/p2', '#/'],
			['#/stories/a1', '#/stories/a1'],
			['#/review/5A/b1', '#/review/5A/b1']
		]) {
			window.location.hash = hash;
			leaveHiddenStory([stories[0]]);
			expect(window.location.hash).toBe(after);
		}
	});
});

describe('watchAccount', () => {
	let stop: () => void;
	const reload = jest
		.spyOn(editorPage, 'reload')
		.mockImplementation(() => undefined);

	beforeEach(() => {
		reload.mockClear();
		setOwnerWallet('5A');
		stop = watchAccount();
	});

	afterEach(() => stop());

	const changed = (key: string, newValue: string | null) =>
		window.dispatchEvent(new StorageEvent('storage', {key, newValue}));

	it('loads again on a log out and on another login', () => {
		changed('wudlands-editor-account', null);
		expect(reload).toHaveBeenCalledTimes(1);
		changed('player_address', '5B');
		expect(reload).toHaveBeenCalledTimes(2);
		changed('wudlands-editor-account', '5B');
		expect(reload).toHaveBeenCalledTimes(3);
	});

	it('stays for the same account, a login that ran out and anything else', () => {
		changed('player_address', '5A');
		changed('player_address', null);
		changed('wudlands-editor-account', '5A');
		changed('twine-stories', 'a1');
		stop();
		changed('player_address', '5B');
		expect(reload).not.toHaveBeenCalled();
	});
});
