import {act, fireEvent, render, screen} from '@testing-library/react';
import * as React from 'react';
import {markReviewCopy, resetReviewCopies} from '../../../util/review-copies';
import {ImageManagerDialog} from '../image-manager';

// Whose images the dialog changes: the author's working ones, or for a
// reviewer's copy the submission's (2026-12-21).

let sent: string[];
let confirm: jest.SpyInstance;

async function show(storyId: string) {
	await act(async () => {
		render(
			<ImageManagerDialog
				collapsed={false}
				highlighted={false}
				maximized={false}
				onChangeCollapsed={jest.fn()}
				onChangeHighlighted={jest.fn()}
				onChangeMaximized={jest.fn()}
				onChangeProps={jest.fn()}
				onClose={jest.fn()}
				storyId={storyId}
			/>
		);
	});
}

beforeEach(() => {
	window.localStorage.clear();
	resetReviewCopies();
	markReviewCopy('review-1', {owner: '5Owner', storyId: 's', problems: []});
	sent = [];
	confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
	(global as any).fetch = jest.fn((url: string, options: any = {}) => {
		if (options.method) {
			sent.push(`${options.method} ${url}`);
		}

		return Promise.resolve({
			ok: true,
			json: () =>
				Promise.resolve(
					options.method
						? {filename: 'gate.webp'}
						: [{filename: 'gate.webp', url: 'x', thumbUrl: 'x', updated: null}]
				)
		});
	});
});

afterEach(() => jest.restoreAllMocks());

it.each([
	['review-1', '/api/auth/twine-reviews/5Owner/s/images', 'Delete "gate.webp" from the submission?', true],
	['own', '/api/auth/me/twine-stories/own/images', 'Passages using it will break', false]
])('changes the right images for %s', async (storyId, api, question, review) => {
	await show(storyId);
	expect(screen.queryByText(/the author's own copy doesn't change/) !== null).toBe(review);
	await act(async () => {
		fireEvent.click(screen.getByRole('button', {name: 'Remove'}));
	});
	expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining(question));
	expect(sent).toEqual([`DELETE ${api}/gate.webp`]);
});
