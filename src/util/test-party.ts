import {Story} from '../store/stories';
import {TEST_CHARACTERS_PASSAGE, TestParty} from './wudlands-runtime';

// The server's check of a test party: the submit's own (backend/test_characters.py),
// no login - editing needs none - and nothing stored.
export const TEST_PARTY_CHECK_URL = '/api/auth/twine-test-party';

const SCENE = `the ${TEST_CHARACTERS_PASSAGE} scene`;

/** The test party has problems: the story doesn't start until they're fixed. */
export class TestPartyProblems extends Error {
	problems: string[];

	constructor(problems: string[]) {
		super(
			`The test party (${SCENE}) has problems, so the story doesn't start:`
		);
		this.name = 'TestPartyProblems';
		this.problems = problems;
	}
}

/**
 * The story's test party, checked by the server, for Test, Run here and Play
 * (docs/STORY-RULES.md "Test characters": the editor's Test refuses to start
 * while the list has problems and says which). Undefined when the story has no
 * TestCharacters scene: it then plays without $char and $lead, as before.
 * Throws TestPartyProblems with the server's list, or an Error when the check
 * couldn't be made.
 */
export async function checkTestParty(
	story: Story
): Promise<TestParty | undefined> {
	const scene = story.passages.find(p => p.name === TEST_CHARACTERS_PASSAGE);

	if (!scene) {
		return undefined;
	}

	const storyInit = story.passages.find(p => p.name === 'StoryInit');
	let response: Response;

	try {
		response = await fetch(TEST_PARTY_CHECK_URL, {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify({
				testCharacters: scene.text,
				storyInit: storyInit?.text ?? null
			})
		});
	} catch {
		throw new Error(
			`Couldn't check the test party (${SCENE}), so the story doesn't start: ` +
				`the server can't be reached. Try again in a moment.`
		);
	}

	if (response.status === 422) {
		throw new TestPartyProblems([
			`${TEST_CHARACTERS_PASSAGE} or StoryInit is too long: a scene holds at most 64 KB`
		]);
	}

	if (!response.ok) {
		throw new Error(
			`Couldn't check the test party (${SCENE}), so the story doesn't start: ` +
				`the server answered ${response.status}. Try again in a moment.`
		);
	}

	const answer = await response.json();

	if (Array.isArray(answer.problems) && answer.problems.length > 0) {
		throw new TestPartyProblems(answer.problems.map(String));
	}

	if (!Array.isArray(answer.party) || !Array.isArray(answer.legendPairs)) {
		throw new Error(
			`Couldn't check the test party (${SCENE}): the server's answer was unreadable.`
		);
	}

	return {characters: answer.party, legendPairs: answer.legendPairs};
}
