import {act, render, screen, waitFor} from '@testing-library/react';
import {createHashHistory} from 'history';
import * as React from 'react';
import {HashRouter, Route, Switch, useParams} from 'react-router-dom';
import {
	cloudListStories,
	getStoryVersion,
	storyVersionLoaded
} from '../../../store/persistence/cloud-sync/cloud-api';
import {Story, useStoriesContext} from '../../../store/stories';
import {fakePassage, fakeStory, FakeStateProvider} from '../../../test-util';
import {loadOwnerWallet, markImageChanged} from '../../../util/twine-images';
import {CLOUD_WAIT_MS, MineLoadRoute} from '../mine-load-route';

jest.mock('../../../store/persistence/cloud-sync/cloud-api', () => ({
	...jest.requireActual('../../../store/persistence/cloud-sync/cloud-api'),
	cloudListStories: jest.fn(),
	getStoryVersion: jest.fn(),
	storyVersionLoaded: jest.fn()
}));
jest.mock('../../../util/twine-images', () => ({
	...jest.requireActual('../../../util/twine-images'),
	loadOwnerWallet: jest.fn(),
	markImageChanged: jest.fn()
}));

const listMock = cloudListStories as jest.Mock;
const versionMock = getStoryVersion as jest.Mock;
const loadedMock = storyVersionLoaded as jest.Mock;

// The submission as the platform has it (backend get_story_version).
const VERSION = {
	ok: true,
	from: 'submission',
	storyId: 'story-1',
	ifid: 'IFID-1',
	name: 'Bell',
	lastUpdate: '2026-12-20T10:00:00+00:00',
	storyData: {startPassage: 'p1', storyFormat: 'SugarCube', storyFormatVersion: '2.37.3'},
	passages: [{...fakePassage(), id: 'p1', name: 'Start', text: 'Ring it [[End]]', tags: []}],
	testCharactersScene: {text: '[{"name":"Grimjaw"}]', tags: [], left: 10, top: 20, width: 100, height: 100},
	images: ['cover.webp'],
	deletedImages: [],
	edit: 'e1'
};

let shown: Story[];

const Opened: React.FC = () => {
	const {storyId} = useParams<{storyId: string}>();

	return <p>Editing {storyId}</p>;
};

const Stories: React.FC = ({children}) => {
	shown = useStoriesContext().stories;
	return <>{children}</>;
};

async function open(stories: Story[]) {
	createHashHistory().push('/mine/story-1');
	await act(async () => {
		render(
			<FakeStateProvider stories={stories}>
				<Stories>
					<HashRouter>
						<Switch>
							<Route path="/mine/:storyId">
								<MineLoadRoute />
							</Route>
							<Route path="/stories/:storyId">
								<Opened />
							</Route>
						</Switch>
					</HashRouter>
				</Stories>
			</FakeStateProvider>
		);
	});
}

const other = () => ({...fakeStory(0), id: 'other', name: 'Other tale'});

describe('<MineLoadRoute>', () => {
	beforeEach(() => {
		(loadOwnerWallet as jest.Mock).mockResolvedValue('5Me');
		listMock.mockResolvedValue([]);
		versionMock.mockResolvedValue(VERSION);
		loadedMock.mockResolvedValue({ok: true, images: ['cover.webp'], deletedImages: []});
	});

	afterEach(() => {
		jest.useRealTimers();
		createHashHistory().push('/');
	});

	it('opens the story the editor has, as it is', async () => {
		await open([{...fakeStory(0), id: 'story-1', name: 'Mine'}]);
		expect(screen.getByText('Editing story-1')).toBeInTheDocument();
		expect(listMock).not.toHaveBeenCalled();
		expect(versionMock).not.toHaveBeenCalled();
		expect(shown.map(story => story.name)).toEqual(['Mine']);
	});

	it('waits for the cloud merge for a story the cloud has, and makes none', async () => {
		jest.useFakeTimers();
		listMock.mockResolvedValue([{storyId: 'story-1', name: 'Bell', lastUpdate: ''}]);
		await open([other()]);
		expect(screen.getByText('Opening your story…')).toBeInTheDocument();
		expect(versionMock).not.toHaveBeenCalled();
		expect(shown.map(story => story.id)).toEqual(['other']);

		await act(async () => {
			jest.advanceTimersByTime(CLOUD_WAIT_MS);
		});
		expect(screen.getByText(/did not load here/)).toBeInTheDocument();
	});

	it('brings a deleted story back from the platform, pictures first, under its own id', async () => {
		await open([other()]);
		await waitFor(() => expect(screen.getByText('Editing story-1')).toBeInTheDocument());
		expect(loadedMock).toHaveBeenCalledWith('story-1', 'e1');
		expect(markImageChanged).toHaveBeenCalledWith('story-1', 'cover.webp');

		const story = shown.find(({id}) => id === 'story-1')!;

		expect([story.name, story.ifid]).toEqual(['Bell', 'IFID-1']);
		expect(story.passages.map(({name}) => name)).toEqual(['Start', 'TestCharacters']);
		expect(story.passages.find(({name}) => name === 'Start')!.id).toBe(story.startPassage);
		expect(story.passages.every(passage => passage.story === 'story-1')).toBe(true);
	});

	it('makes no story when the pictures could not be copied', async () => {
		loadedMock.mockResolvedValue({ok: false, detail: 'Could not copy the pictures'});
		await open([other()]);
		expect(await screen.findByText('Not opened - Could not copy the pictures')).toBeInTheDocument();
		expect(shown.map(story => story.id)).toEqual(['other']);
	});

	it('says so when the platform has no version of it', async () => {
		versionMock.mockResolvedValue({
			ok: false,
			detail: 'This story is neither waiting for review nor live'
		});
		await open([other()]);
		expect(
			await screen.findByText('Not opened - This story is neither waiting for review nor live')
		).toBeInTheDocument();
		expect(loadedMock).not.toHaveBeenCalled();
	});

	it('asks to log in first', async () => {
		(loadOwnerWallet as jest.Mock).mockResolvedValue('');
		await open([other()]);
		expect(await screen.findByText(/Log in on the website first/)).toBeInTheDocument();
		expect(listMock).not.toHaveBeenCalled();
	});

	it("says so when the cloud can't be asked, and changes nothing", async () => {
		listMock.mockResolvedValue(null);
		await open([other()]);
		expect(await screen.findByText(/couldn't be reached/)).toBeInTheDocument();
		expect(versionMock).not.toHaveBeenCalled();
	});
});
