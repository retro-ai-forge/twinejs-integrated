import {act, fireEvent, render, screen} from '@testing-library/react';
import * as React from 'react';
import {cloudSaveStory} from '../../../store/persistence/cloud-sync/cloud-api';
import {fakeStory} from '../../../test-util';
import {SubmitReviewBanner} from '../submit-review-banner';

jest.mock('../../../store/persistence/cloud-sync/cloud-api');

const saveMock = cloudSaveStory as jest.Mock;

function setSearch(search: string) {
	window.history.replaceState(null, '', `/${search}`);
}

function answer(status: number, body: object) {
	(global as any).fetch = jest.fn(() =>
		Promise.resolve({status, json: () => Promise.resolve(body)})
	);
}

describe('<SubmitReviewBanner>', () => {
	beforeEach(() => {
		saveMock.mockResolvedValue({ok: true, storyId: 'x', sizeBytes: 1});
	});

	afterEach(() => setSearch(''));

	it('offers a real submit outside the tutorial', () => {
		render(<SubmitReviewBanner story={fakeStory()} />);
		expect(screen.getByRole('button', {name: 'Submit for review'})).toBeInTheDocument();
		expect(screen.queryByRole('button', {name: 'Quest check'})).toBeNull();
	});

	describe('in the tutorial editor (?tutorial=1)', () => {
		beforeEach(() => setSearch('?tutorial=1'));

		it('offers only the quest check', () => {
			render(<SubmitReviewBanner story={fakeStory()} />);
			expect(screen.getByRole('button', {name: 'Quest check'})).toBeInTheDocument();
			expect(screen.queryByRole('button', {name: 'Submit for review'})).toBeNull();
		});

		it('saves, then calls the check route, never submit', async () => {
			const story = fakeStory();

			answer(200, {ok: true, warnings: []});
			render(<SubmitReviewBanner story={story} />);
			await act(async () => {
				fireEvent.click(screen.getByRole('button', {name: 'Quest check'}));
			});
			expect(saveMock).toHaveBeenCalledWith(story);
			const fetchMock = (global as any).fetch as jest.Mock;

			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(fetchMock.mock.calls[0][0]).toBe(
				`/api/auth/me/twine-stories/${encodeURIComponent(story.id)}/check`
			);
			expect(screen.getByText('Passes the story check')).toBeInTheDocument();
		});

		it('shows the problems when the check refuses', async () => {
			answer(200, {ok: false, errors: ['one', 'two'], warnings: []});
			render(<SubmitReviewBanner story={fakeStory()} />);
			await act(async () => {
				fireEvent.click(screen.getByRole('button', {name: 'Quest check'}));
			});
			expect(screen.getByText('Not yet - 2 problems')).toBeInTheDocument();
			expect(screen.getByRole('button', {name: 'Details'})).toBeInTheDocument();
		});

		it('asks to log in when the save fails', async () => {
			saveMock.mockResolvedValue(null);
			answer(200, {});
			render(<SubmitReviewBanner story={fakeStory()} />);
			await act(async () => {
				fireEvent.click(screen.getByRole('button', {name: 'Quest check'}));
			});
			expect(screen.getByText('Cloud save failed - log in first')).toBeInTheDocument();
			expect((global as any).fetch).not.toHaveBeenCalled();
		});
	});
});

describe('the tutorial step from the page', () => {
	const {
		listenForTutorialStep,
		resetTutorialStep,
		tutorialStep
	} = jest.requireActual('../../../util/tutorial-editor');

	beforeEach(() => {
		setSearch('?tutorial=1');
		resetTutorialStep();
		listenForTutorialStep();
		saveMock.mockResolvedValue({ok: true, storyId: 'x', sizeBytes: 1});
	});

	afterEach(() => setSearch(''));

	function fromParent(data: object, origin = window.location.origin) {
		window.dispatchEvent(new MessageEvent('message', {data, origin, source: window.parent}));
	}

	it('keeps the step the page sends, and ignores other origins', () => {
		fromParent({type: 'wudlands-tutorial-step', tutorial: 'imports', step: 'export'}, 'https://evil.example');
		expect(tutorialStep()).toBeNull();
		fromParent({type: 'wudlands-tutorial-step', tutorial: 'imports', step: 'export'});
		expect(tutorialStep()).toEqual({tutorial: 'imports', step: 'export'});
	});

	it('sends the step with the check and tells the page the answer', async () => {
		const posted = jest.spyOn(window.parent, 'postMessage');

		fromParent({type: 'wudlands-tutorial-step', tutorial: 'imports', step: 'export'});
		answer(200, {ok: true, warnings: [], tutorial: {credited: true}});
		render(<SubmitReviewBanner story={fakeStory()} />);
		await act(async () => {
			fireEvent.click(screen.getByRole('button', {name: 'Quest check'}));
		});
		const init = ((global as any).fetch as jest.Mock).mock.calls[0][1];

		expect(JSON.parse(init.body)).toEqual({tutorial: 'imports', step: 'export'});
		// In jsdom the test window is its own parent: the report goes nowhere, so it isn't sent.
		expect(posted).not.toHaveBeenCalled();
		posted.mockRestore();
	});
});

describe('a step check in the bar', () => {
	beforeEach(() => {
		setSearch('?tutorial=1');
		saveMock.mockResolvedValue({ok: true, storyId: 'x', sizeBytes: 1});
	});

	afterEach(() => setSearch(''));

	it('speaks of the step, not the story check', async () => {
		answer(200, {ok: false, errors: ['No scene is called Start'], tutorial: {passed: false}});
		render(<SubmitReviewBanner story={fakeStory()} />);
		await act(async () => {
			fireEvent.click(screen.getByRole('button', {name: 'Quest check'}));
		});
		expect(screen.getByText('Not yet - see the tutorial')).toBeInTheDocument();
		expect(screen.queryByRole('button', {name: 'Details'})).toBeNull();
	});
});
