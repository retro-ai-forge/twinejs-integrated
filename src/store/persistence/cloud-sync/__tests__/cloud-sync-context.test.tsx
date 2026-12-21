import {act, render} from '@testing-library/react';
import * as React from 'react';
import {fakeStory} from '../../../../test-util';
import {markReviewCopy, resetReviewCopies} from '../../../../util/review-copies';
import {editorPage, storiesToShow} from '../../../../util/story-owners';
import {setOwnerWallet} from '../../../../util/twine-images';
import {CloudSyncProvider, useCloudSync} from '../cloud-sync-context';

// A reviewer's copy of a submission is another author's story: whatever its
// mark says, it never reaches the reviewer's stories on the server.

let sync: ReturnType<typeof useCloudSync>;
let fetchMock: jest.Mock;

const Inner = () => {
	sync = useCloudSync();
	return null;
};

function written() {
	return fetchMock.mock.calls
		.filter(([, options]) => options && options.method)
		.map(([url, options]) => `${options.method} ${url}`);
}

beforeEach(() => {
	jest.useFakeTimers();
	window.localStorage.clear();
	resetReviewCopies();
	setOwnerWallet('5Me');
	fetchMock = jest.fn(() =>
		Promise.resolve({ok: true, status: 200, json: () => Promise.resolve([])})
	);
	(global as any).fetch = fetchMock;
	render(
		<CloudSyncProvider>
			<Inner />
		</CloudSyncProvider>
	);
});

afterEach(() => {
	jest.useRealTimers();
	setOwnerWallet('');
});

describe('cloud sync', () => {
	it('saves own stories but never a review copy, with its mark or without', async () => {
		markReviewCopy('review-marked', {owner: '5Owner', storyId: 's', problems: []});
		await act(async () => {
			await sync.mergeFromCloud(
				[
					{...fakeStory(), id: 'own'},
					{...fakeStory(), id: 'review-marked'},
					{...fakeStory(), id: 'review-lost'}
				],
				jest.fn()
			);
			jest.advanceTimersByTime(20000);
		});

		expect(written()).toEqual(['PUT /api/auth/me/twine-stories/own']);
	});

	it('deletes a review copy here only', async () => {
		await act(async () => {
			sync.queueDelete('review-lost');
			sync.queueDelete('own');
		});

		expect(written()).toEqual(['DELETE /api/auth/me/twine-stories/own']);
	});

	it('names the account shown, and loads the editor again when another is logged in', async () => {
		const reload = jest.spyOn(editorPage, 'reload').mockImplementation(() => undefined);

		sync.queueSave({...fakeStory(), id: 'own'});
		fetchMock.mockResolvedValue({ok: false, status: 412, json: async () => ({})});
		await act(async () => {
			jest.advanceTimersByTime(20000);
		});
		expect(fetchMock.mock.calls[0][1].headers['X-Wudlands-Account']).toBe('5Me');
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('sends nothing without a login: another tab may have logged in since', async () => {
		setOwnerWallet('');
		await act(async () => {
			sync.queueSave({...fakeStory(), id: 'own'});
			sync.queueDelete('other');
			jest.advanceTimersByTime(20000);
		});
		expect(written()).toEqual([]);
		expect(sync.syncStatuses.own).toBe('idle');
	});

	function database(...stories: {id: string; name: string}[]) {
		const metas = stories.map(({id, name}) => ({storyId: id, name, lastUpdate: '2026-12-20T10:00:00Z'}));

		fetchMock.mockImplementation(async (url: string) => {
			const one = metas.find(meta => url.endsWith(`/${meta.storyId}`));

			return {ok: true, status: 200, json: async () => (one ? {...one, passages: []} : metas)};
		});
	}

	it('loads a story from the database under a free name when its own is taken here', async () => {
		const dispatch = jest.fn();

		database({id: 'c1', name: 'Quest 1'}, {id: 'c2', name: 'Quest 1'});
		await act(async () => {
			await sync.mergeFromCloud([{...fakeStory(), id: 'own', name: 'Quest 1'}], dispatch);
		});
		expect(dispatch.mock.calls.map(([{type, props}]) => [type, props.id, props.name])).toEqual([
			['createStory', 'c1', 'Quest 1 1'],
			['createStory', 'c2', 'Quest 1 2']
		]);
	});

	it("never overwrites a story kept here for another account", async () => {
		const dispatch = jest.fn();

		window.localStorage.setItem('wudlands-story-owners', '{"c1": {"account": "5Other"}}');
		await storiesToShow([]);
		database({id: 'c1', name: 'Shared'});
		await act(async () => {
			await sync.mergeFromCloud([], dispatch);
		});
		expect(dispatch).not.toHaveBeenCalled();
	});
});
