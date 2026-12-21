import {fakePassage, fakeStory} from '../../../../../test-util';
import {noteStorySaved, storiesToShow} from '../../../../../util/story-owners';
import {setOwnerWallet} from '../../../../../util/twine-images';
import {freeSpace} from '../free-space';
import {load} from '../load';
import {doUpdateTransaction, savePassage, saveStory} from '../save';

// The browser's storage is full: other accounts' stories the database has make room.

function story(id: string) {
	const made = {...fakeStory(0), id, lastUpdate: new Date('2026-12-20T10:00:00Z')};

	return {...made, passages: [1, 2].map(n => ({...fakePassage(), id: `${id}-p${n}`, story: id}))};
}

function keep(made: ReturnType<typeof story>) {
	doUpdateTransaction(transaction => {
		saveStory(transaction, made);
		made.passages.forEach(passage => savePassage(transaction, passage));
	});
}

const ids = async () => (await load()).map(({id}) => id).sort();

beforeEach(async () => {
	window.localStorage.clear();
	(global as any).fetch = jest.fn(async () => ({
		ok: true,
		json: async () => ({mine: [], others: []})
	}));
	// 5A: one story the database has, one with a newer change here, one never saved.
	const [saved, changed, unsaved] = ['saved', 'changed', 'unsaved'].map(story);

	[saved, changed, unsaved].forEach(keep);
	setOwnerWallet('5A');
	await storiesToShow([saved, changed, unsaved]);
	noteStorySaved('saved', saved.lastUpdate);
	noteStorySaved('changed', new Date('2026-12-19T10:00:00Z'));
	// 5B logs in and has a saved story too.
	setOwnerWallet('5B');
	keep(story('mine'));
	await storiesToShow([saved, changed, unsaved, story('mine')]);
	noteStorySaved('mine', new Date('2026-12-20T10:00:00Z'));
});

afterEach(() => {
	jest.restoreAllMocks();
	setOwnerWallet('');
});

it("removes only another account's story that is saved as it is here", async () => {
	expect(freeSpace()).toBe(true);
	expect(await ids()).toEqual(['changed', 'mine', 'unsaved']);
	expect((await load()).every(({passages}) => passages.length === 2)).toBe(true);
	expect(Object.keys(window.localStorage).filter(key => key.includes('saved-p1'))).toEqual([
		'twine-passages-unsaved-p1'
	]);
	expect(freeSpace()).toBe(false);
});

function fullUntil(freed: () => boolean) {
	const set = Storage.prototype.setItem;

	jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
		this: Storage,
		key: string,
		value: string
	) {
		if (key.startsWith('twine-stories-') && !freed()) {
			throw new DOMException('full', 'QuotaExceededError');
		}
		set.call(this, key, value);
	});
}

it('saves again once there is room', async () => {
	fullUntil(() => !window.localStorage.getItem('twine-stories-saved'));
	keep(story('next'));
	expect(await ids()).toEqual(['changed', 'mine', 'next', 'unsaved']);
});

it('still reports a full storage when nothing can go', () => {
	freeSpace();
	fullUntil(() => false);
	expect(() => keep(story('next'))).toThrow('full');
});
