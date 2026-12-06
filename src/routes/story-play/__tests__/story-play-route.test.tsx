import {render, waitFor} from '@testing-library/react';
import {createHashHistory} from 'history';
import * as React from 'react';
import {HashRouter, Route} from 'react-router-dom';
import {usePublishing} from '../../../store/use-publishing';
import {replaceDom} from '../../../util/replace-dom';
import {StoryPlayRoute} from '../story-play-route';

jest.mock('../../../store/use-publishing');
jest.mock('../../../util/replace-dom');

describe('<StoryPlayRoute>', () => {
	const usePublishingMock = usePublishing as jest.Mock;

	beforeEach(() => (replaceDom as jest.Mock).mockClear());

	function renderComponent(route: string) {
		const history = createHashHistory();

		history.push(route);
		return render(
			<HashRouter>
				<Route path="/stories/:storyId/play">
					<StoryPlayRoute />
				</Route>
			</HashRouter>
		);
	}

	it('replaces the DOM with a playable version of the story in :storyId', async () => {
		const publishStory = jest.fn(
			jest.fn(() => Promise.resolve('mock-published-story'))
		);

		usePublishingMock.mockReturnValue({publishStory});
		renderComponent('/stories/123/play');
		// The story runs in the sealed frame replaceDom makes.
		await waitFor(() =>
			expect(replaceDom).toHaveBeenCalledWith('mock-published-story')
		);
		expect(publishStory.mock.calls).toEqual([['123', {withTestParty: true}]]);
	});

	it('shows an error message if publishing fails', async () => {
		const publishStory = jest.fn(
			jest.fn(() => Promise.reject(new Error('mock-error-message')))
		);

		usePublishingMock.mockReturnValue({publishStory});
		renderComponent('/stories/123/play');
		await waitFor(() =>
			expect(document.body.textContent).toContain('mock-error-message')
		);
	});
});
