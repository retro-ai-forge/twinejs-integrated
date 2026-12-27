import {act, fireEvent, render, screen} from '@testing-library/react';
import * as React from 'react';
import {
	cloudSaveStory,
	reviewSaveStory
} from '../../../store/persistence/cloud-sync/cloud-api';
import {fakeStory} from '../../../test-util';
import {markReviewCopy, resetReviewCopies} from '../../../util/review-copies';
import {SubmitReviewBanner, timeLeft} from '../submit-review-banner';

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

// Each request answered by how its address ends (no answer: 404); an answer
// may be a function, to change between calls, and set its own status.
function answers(byEnd: Record<string, object | (() => object)>) {
	(global as any).fetch = jest.fn((url: string) => {
		const found = Object.entries(byEnd).find(([end]) => url.endsWith(end));
		const body = found ? (typeof found[1] === 'function' ? found[1]() : found[1]) : {};
		const status = found ? (body as any).status ?? 200 : 404;

		return Promise.resolve({
			ok: status < 400,
			status,
			json: () => Promise.resolve(body)
		});
	});
}

const DAY = 24 * 60 * 60 * 1000;
const inMs = (ms: number) => new Date(Date.now() + ms).toISOString();
const sugarCube = () => ({...fakeStory(), storyFormat: 'SugarCube', storyFormatVersion: '2.37.3'});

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
			await screen.findByText('The 7 days of grace are over: it waits for the reviewers')
		).toBeInTheDocument();
		expect(screen.queryByRole('link')).toBeNull();
		// The server would refuse it.
		expect(screen.queryByRole('button', {name: /Submit/})).toBeNull();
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

describe('where the submission stands', () => {
	beforeEach(() => {
		saveMock.mockResolvedValue({ok: true, storyId: 'x', sizeBytes: 1});
	});

	afterEach(() => jest.useRealTimers());

	const waiting = (more: object = {}) => ({
		owner: '5Owner',
		submitted: true,
		hasTestParty: true,
		graceOver: false,
		mayTest: true,
		graceEnds: inMs(5 * DAY - 1000),
		...more
	});

	async function submit() {
		jest.useFakeTimers();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', {name: /^Submit/}));
		});
		await act(async () => {
			jest.runOnlyPendingTimers();
		});
	}

	it('says the time left and offers to submit again in the 7 days', async () => {
		answers({'/submission': waiting()});
		render(<SubmitReviewBanner story={sugarCube()} />);
		expect(await screen.findByText('Waiting for review · 5 days left')).toBeInTheDocument();
		expect(screen.getByRole('button', {name: 'Submit again'})).toBeInTheDocument();
		expect(screen.getByRole('link', {name: 'Play on server ↗'})).toBeInTheDocument();
	});

	it('keeps Submit after a submit, for the next change', async () => {
		answers({'/submit': {ok: true, warnings: [], owner: '5Owner', hasTestParty: true, graceEnds: inMs(7 * DAY)}});
		render(<SubmitReviewBanner story={sugarCube()} />);
		await submit();
		expect(screen.getByText('Submitted for review · 7 days left')).toBeInTheDocument();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', {name: 'Submit again'}));
		});
		expect(
			((global as any).fetch as jest.Mock).mock.calls.filter(([url]) => url.endsWith('/submit'))
		).toHaveLength(2);
	});

	it('keeps Submit after a submit with warnings too', async () => {
		answers({'/submit': {ok: true, warnings: ['one'], owner: '5Owner', hasTestParty: true, graceEnds: inMs(7 * DAY)}});
		render(<SubmitReviewBanner story={sugarCube()} />);
		await submit();
		expect(screen.getByText(/Submitted with 1 warning/)).toBeInTheDocument();
		expect(screen.getByRole('button', {name: 'Submit again'})).toBeInTheDocument();
	});

	it('takes Submit away when the 7 days run out while it is open', async () => {
		jest.useFakeTimers();
		answers({'/submission': waiting({graceEnds: inMs(30 * 1000)})});
		render(<SubmitReviewBanner story={sugarCube()} />);
		await act(async () => {});
		expect(screen.getByText('Waiting for review · 1 minute left')).toBeInTheDocument();
		await act(async () => {
			jest.advanceTimersByTime(60 * 1000);
		});
		expect(
			screen.getByText('The 7 days of grace are over: it waits for the reviewers')
		).toBeInTheDocument();
		expect(screen.queryByRole('button', {name: /Submit/})).toBeNull();
	});

	it('reads the submission again when the server refuses a submit', async () => {
		let graceOver = false;

		answers({
			'/submission': () => waiting(graceOver ? {graceOver: true, mayTest: false} : {}),
			'/submit': () => {
				graceOver = true;
				return {status: 409, detail: 'Review window closed — this story is locked until it has been reviewed'};
			}
		});
		render(<SubmitReviewBanner story={sugarCube()} />);
		await screen.findByText('Waiting for review · 5 days left');
		await submit();
		expect(screen.getByText(/^Review window closed/)).toBeInTheDocument();
		await act(async () => {
			fireEvent.click(screen.getByRole('button', {name: 'Retry'}));
		});
		expect(
			screen.getByText('The 7 days of grace are over: it waits for the reviewers')
		).toBeInTheDocument();
		expect(screen.queryByRole('button', {name: /Submit/})).toBeNull();
	});

	it('says what a reviewer changed after the 7 days, with nothing to submit', async () => {
		answers({
			'/submission': waiting({
				graceOver: true,
				mayTest: false,
				reviewChanges: {edit: 'e1', scenes: ['Start'], images: []}
			})
		});
		render(<SubmitReviewBanner story={sugarCube()} />);
		expect(
			await screen.findByText('A reviewer changed Start · it waits for the reviewers')
		).toBeInTheDocument();
		expect(screen.getByRole('button', {name: 'Load their version'})).toBeInTheDocument();
		expect(screen.queryByRole('button', {name: /Submit/})).toBeNull();
	});
});

describe("a reviewer's Save review", () => {
	const reviewSaveMock = reviewSaveStory as jest.Mock;

	beforeEach(() => {
		window.localStorage.clear();
		resetReviewCopies();
		markReviewCopy('review-1', {
			owner: '5Owner',
			storyId: 's',
			problems: [],
			edit: 'e0',
			authorMayChange: false
		});
	});

	afterEach(() => jest.useRealTimers());

	it('plays the saved version on the server when it has a test party', () => {
		markReviewCopy('review-1', {
			owner: '5Owner',
			storyId: 's',
			problems: [],
			edit: 'e0',
			hasTestParty: true
		});
		render(<SubmitReviewBanner story={{...fakeStory(), id: 'review-1'}} />);

		const link = screen.getByRole('link', {name: 'Play on server ↗'});

		expect(link).toHaveAttribute('href', '/tale/test/5Owner/s');
		expect(link).toHaveAttribute('target', '_blank');
	});

	it('says how to get a test party, and offers it once a Save review stored one', async () => {
		jest.useFakeTimers();
		render(<SubmitReviewBanner story={{...fakeStory(), id: 'review-1'}} />);
		expect(screen.queryByRole('link')).toBeNull();
		expect(
			screen.getByText('No test party: add TestCharacters and Save review')
		).toBeInTheDocument();

		reviewSaveMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			edit: 'e1',
			hasTestParty: true
		});
		await act(async () => {
			fireEvent.click(screen.getByRole('button', {name: 'Save review'}));
		});
		await act(async () => {
			jest.advanceTimersByTime(400);
		});
		expect(screen.getByRole('link', {name: 'Play on server ↗'})).toHaveAttribute(
			'href',
			'/tale/test/5Owner/s'
		);
	});

	it('shows its progress while saving, then the answer, never the opening words', async () => {
		jest.useFakeTimers();

		const {container} = render(
			<SubmitReviewBanner story={{...fakeStory(), id: 'review-1'}} />
		);
		const bar = () => container.firstChild as HTMLElement;

		for (const edit of ['e1', 'e2']) {
			let answerSave!: (saved: object) => void;

			reviewSaveMock.mockImplementationOnce(
				() => new Promise(resolve => (answerSave = resolve))
			);
			await act(async () => {
				fireEvent.click(screen.getByRole('button', {name: 'Save review'}));
			});
			// A progress bar in the plain colour, as a submit's: not the opening orange.
			expect(screen.getByText('Saving review…')).toBeInTheDocument();
			expect(screen.getByRole('progressbar')).toBeInTheDocument();
			expect(bar()).not.toHaveClass('submit-review-warn');
			expect(screen.queryByText(/Never synced/)).toBeNull();
			expect(screen.queryByRole('button')).toBeNull();

			await act(async () => answerSave({ok: true, status: 200, edit}));
			await act(async () => {
				jest.advanceTimersByTime(400);
			});
			expect(bar()).toHaveClass('submit-review-submitted');
			expect(screen.getByText(/^Review saved/)).toBeInTheDocument();
		}
	});
});

describe('timeLeft', () => {
	const HOUR = 60 * 60 * 1000;

	it.each([
		[7 * DAY - 5000, '7 days left'],
		[5 * DAY, '5 days left'],
		[DAY + HOUR, '1 day left'],
		[DAY - 1, '24 hours left'],
		[13 * HOUR - 60 * 1000, '13 hours left'],
		[HOUR, '1 hour left'],
		[20 * 60 * 1000, '20 minutes left'],
		[1000, '1 minute left']
	])('%d ms is "%s"', (ms, text) => {
		expect(timeLeft(ms)).toBe(text);
	});
});
