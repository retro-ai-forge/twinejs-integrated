import {act, fireEvent, render, screen} from '@testing-library/react';
import * as React from 'react';
import {Story, useStoriesContext} from '../../../store/stories';
import {UndoableStoriesContextProvider, useUndoableStoriesContext} from '../../../store/undoable-stories';
import {fakePassage, fakeStory, FakeStateProvider} from '../../../test-util';
import {markReviewCopy, resetReviewCopies, reviewCopyOf} from '../../../util/review-copies';
import {SubmitReviewBanner} from '../submit-review-banner';

// The author's side of a reviewer's change (2026-12-21), and two reviewers at
// once. The server is a small fake; the stories are the editor's own state.

const CHANGES = {edit: 'e1', scenes: ['Start'], images: ['cover.webp']};

let mine: Story;
let stories: Story[];
let undo: (() => void) | undefined;
let calls: {url: string; body: any}[];
let server: Record<string, (body: any) => any>;
let confirmed: boolean;

const Inner = () => {
	const context = useStoriesContext();

	stories = context.stories;
	undo = useUndoableStoriesContext().undo;
	return <SubmitReviewBanner story={context.stories.find(({id}) => id === mine.id)!} />;
};

async function show(story: Story) {
	mine = story;
	await act(async () => {
		render(
			<FakeStateProvider stories={[story]}>
				<UndoableStoriesContextProvider>
					<Inner />
				</UndoableStoriesContextProvider>
			</FakeStateProvider>
		);
	});
}

const click = (name: string) =>
	act(async () => {
		fireEvent.click(screen.getByRole('button', {name}));
	});
const called = () => calls.map(({url}) => url.replace(/story-1-?[\w-]*|[\w-]{36}/g, '*'));
const texts = (story: Story) => story.passages.map(({name, text}) => `${name}: ${text}`);

function own(): Story {
	return {
		...fakeStory(0),
		id: 'story-1',
		name: 'Bell',
		storyFormat: 'SugarCube',
		storyFormatVersion: '2.37.3',
		script: '',
		stylesheet: '',
		startPassage: 'a',
		passages: [{...fakePassage(), id: 'a', name: 'Start', text: 'Mine', tags: [], story: 'story-1'}]
	};
}

beforeEach(() => {
	window.localStorage.clear();
	resetReviewCopies();
	calls = [];
	confirmed = true;
	jest.spyOn(window, 'confirm').mockImplementation(() => confirmed);
	server = {
		submission: () => ({owner: '5Me', submitted: true, reviewChanges: CHANGES}),
		version: () => ({
			from: 'submission',
			storyData: {startPassage: 'r'},
			passages: [{...fakePassage(), id: 'r', name: 'Start', text: 'Theirs', tags: []}],
			images: ['cover.webp'],
			deletedImages: ['old.webp'],
			edit: 'e1'
		}),
		'version-loaded': () => ({ok: true, images: ['cover.webp'], deletedImages: ['old.webp']}),
		submit: () => ({ok: true, owner: '5Me', warnings: []})
	};
	(global as any).fetch = jest.fn((url: string, options: any = {}) => {
		const body = options.body ? JSON.parse(options.body) : undefined;
		const name = Object.keys(server).find(key => new RegExp(`/${key}(/|$)`).test(url));
		const data = name ? server[name](body) : {ok: true};

		if (options.method) {
			calls.push({url: url.replace('/api/auth', ''), body});
		}
		const status = typeof data.status === 'number' ? data.status : 200;

		return Promise.resolve({
			ok: status < 400,
			status,
			json: () => Promise.resolve(data)
		});
	});
});

afterEach(() => jest.restoreAllMocks());

describe('a submission a reviewer changed', () => {
	it('overwrites the own copy, images first, after asking', async () => {
		await show(own());
		expect(screen.getByText('A reviewer changed Start, 1 image')).toBeInTheDocument();
		await click('Load their version');

		expect(window.confirm).toHaveBeenCalledWith(
			'Load the reviewed version? It overwrites your own text and 2 images. No copy of yours is kept.'
		);
		// No copy of the own images, and no second story.
		expect(called()).toEqual(['/me/twine-stories/*/version-loaded']);
		expect(calls[0].body).toEqual({edit: 'e1'});
		expect(stories.map(story => [story.name, texts(story)])).toEqual([['Bell', ['Start: Theirs']]]);
		expect(screen.getByText('The reviewed version is loaded.')).toBeInTheDocument();
		expect(screen.queryByRole('button', {name: 'Load their version'})).toBeNull();

		act(() => undo!());
		expect(texts(stories[0])).toEqual(['Start: Mine']);
	});

	it.each([
		['the author says no', () => (confirmed = false), /A reviewer changed/],
		['it changed again meanwhile', () => (server['version-loaded'] = () => ({status: 409, detail: 'changed it again'})), /changed it again/]
	])('changes nothing when %s', async (_why, arrange, text) => {
		arrange();
		await show(own());
		await click('Load their version');
		expect(stories.map(texts)).toEqual([['Start: Mine']]);
		expect(screen.getByText(text as RegExp)).toBeInTheDocument();
		expect(screen.getByRole('button', {name: 'Load their version'})).toBeInTheDocument();
	});

	it('is only noted when the editor has it already', async () => {
		server.version = () => ({
			from: 'submission',
			storyData: {startPassage: 'r'},
			passages: [{...fakePassage(), id: 'r', name: 'Start', text: 'Mine', tags: []}],
			images: [],
			deletedImages: [],
			edit: 'e1'
		});
		await show(own());
		await click('Load their version');
		expect(window.confirm).not.toHaveBeenCalled();
		expect(called()).toEqual(['/me/twine-stories/*/version-loaded']);
		expect(screen.getByText('Your editor already has the reviewed version.')).toBeInTheDocument();
	});

	it('is replaced by a submit only when its author says so', async () => {
		server.submit = body =>
			body.replaceReviewEdit === 'e1'
				? {ok: true, owner: '5Me', warnings: []}
				: {ok: false, status: 'reviewerEdited', reviewChanges: CHANGES};
		await show(own());
		await click('Submit again');
		expect(screen.getByText(/Not submitted: .* a reviewer's changes to Start, 1 image$/)).toBeInTheDocument();
		expect(screen.getByRole('button', {name: 'Load their version'})).toBeInTheDocument();
		await click('Submit mine anyway');
		expect(screen.getByText('Submitted for review')).toBeInTheDocument();
	});
});

it('offers to load changed images alone, too', async () => {
	server.submission = () => ({owner: '5Me', submitted: true, reviewChanges: {...CHANGES, scenes: []}});
	await show(own());
	expect(screen.getByText('A reviewer changed 1 image')).toBeInTheDocument();
	expect(screen.getByRole('button', {name: 'Load their version'})).toBeInTheDocument();
});

it('offers the live version of a live story, and no submit', async () => {
	server.submission = () => ({owner: '5Me', submitted: false, live: true});
	await show(own());
	expect(screen.queryByRole('button', {name: 'Submit for review'})).toBeNull();
	expect(screen.getByRole('button', {name: 'Load live version'})).toBeInTheDocument();
});

it('offers nothing to load on an ordinary story', async () => {
	server.submission = () => ({owner: '5Me', submitted: false, live: false});
	await show(own());
	expect(screen.getByRole('button', {name: 'Submit for review'})).toBeInTheDocument();
	expect(screen.queryByRole('button', {name: /^Load/})).toBeNull();
});

describe('a reviewer saving', () => {
	it('is asked before another reviewer\'s change is replaced', async () => {
		markReviewCopy('review-1', {owner: '5Owner', storyId: 's', problems: [], edit: 'e0', authorMayChange: true});
		server['twine-reviews'] = body =>
			body.replaceReviewEdit === 'e1'
				? {ok: true, edit: 'e2'}
				: {ok: false, status: 'reviewerEdited', reviewChanges: CHANGES};
		await show({...own(), id: 'review-1'});
		expect(screen.getByText(/Its author may still submit again/)).toBeInTheDocument();
		await click('Save review');
		expect(calls[0].body).toMatchObject({baseEdit: 'e0'});
		// After the save's progress bar.
		expect(await screen.findByText(/Not saved: .* another reviewer's changes to Start$/)).toBeInTheDocument();
		await click('Save mine anyway');
		expect(await screen.findByText(/Review saved - its author is told/)).toBeInTheDocument();
		// The next save knows of this one.
		expect(reviewCopyOf('review-1')!.edit).toBe('e2');
	});
});
