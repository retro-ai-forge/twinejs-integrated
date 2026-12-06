import {fakePassage, fakeStory} from '../../test-util';
import {checkTestParty, TEST_PARTY_CHECK_URL, TestPartyProblems} from '../test-party';

describe('checkTestParty()', () => {
	let fetchMock: jest.Mock;

	function storyWith(...scenes: [string, string][]) {
		const story = fakeStory(1);

		story.passages[0].name = 'Start';
		for (const [name, text] of scenes) {
			story.passages.push(fakePassage({name, text}));
		}
		return story;
	}

	function answer(status: number, body: unknown) {
		fetchMock.mockResolvedValue({
			ok: status >= 200 && status < 300,
			status,
			json: async () => body
		});
	}

	beforeEach(() => {
		fetchMock = jest.fn();
		(window as any).fetch = fetchMock;
	});

	afterEach(() => {
		delete (window as any).fetch;
	});

	it('asks nothing and gives no party without a TestCharacters scene', async () => {
		expect(await checkTestParty(storyWith(['StoryInit', '']))).toBeUndefined();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('sends the scene and StoryInit to the server and returns its party', async () => {
		const party = [{id: 'test1', name: 'Grimjaw Ironfoot'}];

		answer(200, {problems: [], party, legendPairs: [['mercy', 'cruelty']]});

		const result = await checkTestParty(
			storyWith(['StoryInit', '<<set $meta_maxCharNum to 2>>'], ['TestCharacters', '[{}]'])
		);

		expect(result).toEqual({characters: party, legendPairs: [['mercy', 'cruelty']]});
		expect(fetchMock.mock.calls[0][0]).toBe(TEST_PARTY_CHECK_URL);
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
			testCharacters: '[{}]',
			storyInit: '<<set $meta_maxCharNum to 2>>'
		});
	});

	it("sends no StoryInit when the story hasn't one", async () => {
		answer(200, {problems: [], party: [], legendPairs: []});
		await checkTestParty(storyWith(['TestCharacters', '[]']));
		expect(JSON.parse(fetchMock.mock.calls[0][1].body).storyInit).toBeNull();
	});

	it("throws the server's problems, so the story doesn't start", async () => {
		answer(200, {problems: ['TestCharacters, character 1 (Elara): "dragon" isn\'t a race in the game']});

		const error = await checkTestParty(storyWith(['TestCharacters', '[]'])).catch(e => e);

		expect(error).toBeInstanceOf(TestPartyProblems);
		expect(error.message).toContain("has problems, so the story doesn't start");
		expect(error.problems).toEqual([
			'TestCharacters, character 1 (Elara): "dragon" isn\'t a race in the game'
		]);
	});

	it('names the size limit when the server refuses a scene as too long', async () => {
		answer(422, {detail: []});

		const error = await checkTestParty(storyWith(['TestCharacters', '[]'])).catch(e => e);

		expect(error.problems[0]).toContain('at most 64 KB');
	});

	it("says so when the server can't be reached or fails", async () => {
		const story = storyWith(['TestCharacters', '[]']);

		fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
		await expect(checkTestParty(story)).rejects.toThrow("the server can't be reached");
		answer(500, {});
		await expect(checkTestParty(story)).rejects.toThrow('the server answered 500');
	});
});
