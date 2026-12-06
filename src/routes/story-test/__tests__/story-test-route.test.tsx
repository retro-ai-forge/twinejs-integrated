import {render, screen, waitFor} from '@testing-library/react';
import {createHashHistory} from 'history';
import * as React from 'react';
import {HashRouter, Route} from 'react-router-dom';
import {usePublishing} from '../../../store/use-publishing';
import {replaceDom} from '../../../util/replace-dom';
import {StoryTestRoute} from '../story-test-route';

jest.mock('../../../store/use-publishing');
jest.mock('../../../util/replace-dom');

describe('<StoryTestRoute>', () => {
	const usePublishingMock = usePublishing as jest.Mock;

	beforeEach(() => (replaceDom as jest.Mock).mockClear());

	function renderComponent(route: string) {
		const history = createHashHistory();

		history.push(route);
		return render(
			<HashRouter>
				<Route path="/stories/:storyId/test" exact>
					<StoryTestRoute />
				</Route>
				<Route path="/stories/:storyId/test/:passageId" exact>
					<StoryTestRoute />
				</Route>
			</HashRouter>
		);
	}

	it('replaces the DOM with a testing version of the story in :storyId', async () => {
		const publishStory = jest.fn(
			jest.fn(() => Promise.resolve('mock-published-story'))
		);

		usePublishingMock.mockReturnValue({publishStory});
		renderComponent('/stories/123/test');
		// The story runs in the sealed frame replaceDom makes.
		await waitFor(() =>
			expect(replaceDom).toHaveBeenCalledWith('mock-published-story')
		);
		expect(publishStory.mock.calls).toEqual([
			['123', {formatOptions: '', startId: undefined, withTestParty: true}]
		]);
	});

	it('replaces the DOM with a testing version of the story in :storyId with a start passage specified by :passageId', async () => {
		const publishStory = jest.fn(
			jest.fn(() => Promise.resolve('mock-published-story'))
		);

		usePublishingMock.mockReturnValue({publishStory});
		renderComponent('/stories/123/test/456');
		// The story runs in the sealed frame replaceDom makes.
		await waitFor(() =>
			expect(replaceDom).toHaveBeenCalledWith('mock-published-story')
		);
		expect(publishStory.mock.calls).toEqual([
			['123', {formatOptions: '', startId: '456', withTestParty: true}]
		]);
	});

	it('shows an error message if publishing fails', async () => {
		const publishStory = jest.fn(
			jest.fn(() => Promise.reject(new Error('mock-error-message')))
		);

		usePublishingMock.mockReturnValue({publishStory});
		renderComponent('/stories/123/test/456');
		await waitFor(() =>
			expect(document.body.textContent).toContain('mock-error-message')
		);
	});
	it("lists a test party's problems and doesn't start the story", async () => {
		const error = Object.assign(
			new Error(
				"The test party (the TestCharacters scene) has problems, so the story doesn't start:"
			),
			{problems: ['first problem', 'second problem']}
		);
		const publishStory = jest.fn(() => Promise.reject(error));

		usePublishingMock.mockReturnValue({publishStory});
		renderComponent('/stories/123/test/456');
		await waitFor(() =>
			expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual([
				'first problem',
				'second problem'
			])
		);
		expect(document.body.textContent).toContain('has problems');
		expect(replaceDom).not.toHaveBeenCalled();
	});
});
