import {act, render} from '@testing-library/react';
import * as React from 'react';
import {fakeStory} from '../../../../test-util';
import {markReviewCopy, resetReviewCopies} from '../../../../util/review-copies';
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

afterEach(() => jest.useRealTimers());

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
});
