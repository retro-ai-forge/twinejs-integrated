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

	it('never offers to submit a review copy that lost its mark', () => {
		render(<SubmitReviewBanner story={{...fakeStory(), id: 'review-lost'}} />);
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.getByText(/lost the link to its submission/)).toBeInTheDocument();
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

describe('Play on server', () => {
	// Each request answered by how its address ends (no answer: 404).
	function answers(byEnd: Record<string, object>) {
		(global as any).fetch = jest.fn((url: string) => {
			const found = Object.entries(byEnd).find(([end]) => url.endsWith(end));

			return Promise.resolve({
				ok: !!found,
				status: found ? 200 : 404,
				json: () => Promise.resolve(found ? found[1] : {})
			});
		});
	}

	// In its 7 days of grace unless told otherwise: its author may play it.
	const submission = (story: {id: string}, more: object) => ({
		'/submission': {
			owner: '5Owner',
			storyId: story.id,
			graceOver: false,
			mayTest: true,
			...more
		}
	});

	beforeEach(() => {
		saveMock.mockResolvedValue({ok: true, storyId: 'x', sizeBytes: 1});
	});

	it('is offered in a new tab while the story waits for review with a test party', async () => {
		const story = fakeStory();

		answers(submission(story, {submitted: true, hasTestParty: true}));
		render(<SubmitReviewBanner story={story} />);

		const link = await screen.findByRole('link', {name: 'Play on server ↗'});

		expect(link).toHaveAttribute('href', `/tale/test/5Owner/${encodeURIComponent(story.id)}`);
		expect(link).toHaveAttribute('target', '_blank');
		expect((global as any).fetch.mock.calls[0][0]).toBe(
			`/api/auth/me/twine-stories/${encodeURIComponent(story.id)}/submission`
		);
	});

	it('says how to get one when the submission has no test party', async () => {
		const story = fakeStory();

		answers(submission(story, {submitted: true, hasTestParty: false}));
		render(<SubmitReviewBanner story={story} />);
		expect(
			await screen.findByText('Add a TestCharacters scene and resubmit to play it on the server')
		).toBeInTheDocument();
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('after the 7 days of grace is for the reviewers only', async () => {
		const story = fakeStory();

		answers(
			submission(story, {
				submitted: true,
				hasTestParty: true,
				graceOver: true,
				mayTest: false
			})
		);
		render(<SubmitReviewBanner story={story} />);
		expect(
			await screen.findByText(
				'The 7 days of grace are over: only the reviewers play it on the server now'
			)
		).toBeInTheDocument();
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('after the 7 days a reviewer who wrote it adds a party with Save review', async () => {
		const story = fakeStory();

		answers(
			submission(story, {
				submitted: true,
				hasTestParty: false,
				graceOver: true,
				mayTest: true
			})
		);
		render(<SubmitReviewBanner story={story} />);
		expect(
			await screen.findByText(
				'No test party: add a TestCharacters scene with Save review to play it on the server'
			)
		).toBeInTheDocument();
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('is not offered for a story that waits for nothing', async () => {
		const story = fakeStory();

		answers(
			submission(story, {submitted: false, hasTestParty: false, mayTest: false})
		);
		render(<SubmitReviewBanner story={story} />);
		await act(async () => {});
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('comes with the answer of a submit', async () => {
		jest.useFakeTimers();

		const story = {...fakeStory(), storyFormat: 'SugarCube', storyFormatVersion: '2.37.3'};

		answers({'/submit': {ok: true, warnings: [], owner: '5Owner', hasTestParty: true}});
		render(<SubmitReviewBanner story={story} />);
		expect(screen.queryByRole('link')).toBeNull();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', {name: 'Submit for review'}));
		});
		await act(async () => {
			jest.runOnlyPendingTimers();
		});
		expect(screen.getByText('Submitted for review')).toBeInTheDocument();
		expect(screen.getByRole('link', {name: 'Play on server ↗'})).toHaveAttribute(
			'href',
			`/tale/test/5Owner/${encodeURIComponent(story.id)}`
		);
		jest.useRealTimers();
	});
});
