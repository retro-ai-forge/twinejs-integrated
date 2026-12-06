/**
 * Whether this editor runs inside the Wudlands tutorial page
 * (app/create/tutorial/TutorialWorkspace.tsx loads it as /twine/?tutorial=1).
 * There the submit bar offers only "Tutorial check": the story check on the
 * saved copy, never a real submit. The editor's own pages live in the hash
 * (HashRouter), so the query stays while the writer moves between them.
 */
export function isTutorialEditor(): boolean {
	try {
		return new URLSearchParams(window.location.search).get('tutorial') === '1';
	} catch {
		return false;
	}
}

/** The tutorial step the page shows (backend/data/tutorials.json ids). */
export interface TutorialStep {
	tutorial: string;
	step: string;
}

// The page and this frame share an origin and talk by postMessage
// (app/lib/tutorials.ts STEP_MESSAGE / RESULT_MESSAGE).
const STEP_MESSAGE = 'wudlands-tutorial-step';
const RESULT_MESSAGE = 'wudlands-tutorial-result';
/** page -> editor: the player has logged in. */
const LOGGED_IN_MESSAGE = 'wudlands-tutorial-logged-in';
/** editor -> page: the login bar's Login was clicked. */
const LOGIN_REQUEST_MESSAGE = 'wudlands-tutorial-login';

function fromPage(event: MessageEvent): boolean {
	return event.origin === window.location.origin && event.source === window.parent;
}

let currentStep: TutorialStep | null = null;
let listening = false;

function isId(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 100;
}

/**
 * Starts listening for the step the tutorial page shows. Only messages from
 * the page that framed us count: same origin, from the parent window.
 */
export function listenForTutorialStep(): void {
	if (listening || !isTutorialEditor()) {
		return;
	}

	listening = true;
	window.addEventListener('message', event => {
		if (!fromPage(event)) {
			return;
		}

		const data = event.data;

		if (data?.type === STEP_MESSAGE) {
			currentStep =
				isId(data.tutorial) && isId(data.step)
					? {tutorial: data.tutorial, step: data.step}
					: null;
		}
	});
}

/** The step the page last said it shows, or null (then the check is the full story check). */
export function tutorialStep(): TutorialStep | null {
	return currentStep;
}

/** Tells the tutorial page what a Tutorial check with a step answered. */
export function reportTutorialResult(result: unknown): void {
	if (window.parent !== window) {
		window.parent.postMessage({type: RESULT_MESSAGE, result}, window.location.origin);
	}
}

/** Calls `onLogin` when the tutorial page says the player logged in; returns the unsubscribe. */
export function listenForTutorialLogin(onLogin: () => void): () => void {
	if (!isTutorialEditor()) {
		return () => undefined;
	}

	const listener = (event: MessageEvent) => {
		if (fromPage(event) && event.data?.type === LOGGED_IN_MESSAGE) {
			onLogin();
		}
	};

	window.addEventListener('message', listener);
	return () => window.removeEventListener('message', listener);
}

/** Asks the tutorial page to log in (its header's Log in). */
export function requestTutorialLogin(): void {
	if (window.parent !== window) {
		window.parent.postMessage({type: LOGIN_REQUEST_MESSAGE}, window.location.origin);
	}
}

/** For tests. */
export function resetTutorialStep(): void {
	currentStep = null;
}
