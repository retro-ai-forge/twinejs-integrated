import * as React from 'react';
import {act, render} from '@testing-library/react';
import {useZoomTransition} from '../use-zoom-transition';

// The zoom the map was last drawn at: the scroll area is only as big as the map
// at that zoom, and the browser cuts a scroll position that doesn't fit.
let drawn = 0;

const Map: React.FC<{zoom: number; scrollTarget: HTMLElement}> = ({
	zoom,
	scrollTarget
}) => {
	drawn = useZoomTransition(zoom, scrollTarget);
	return null;
};

/** A scroll area showing `view` px of a map `size` px wide and high at zoom 1. */
function fakeScrollArea(size: number, view: number) {
	const scroll = {left: 0, top: 0};
	const fit = (value: number) =>
		Math.min(Math.max(0, value), size * drawn - view);

	return {
		clientWidth: view,
		clientHeight: view,
		get scrollLeft() {
			return scroll.left;
		},
		set scrollLeft(value: number) {
			scroll.left = fit(value);
		},
		get scrollTop() {
			return scroll.top;
		},
		set scrollTop(value: number) {
			scroll.top = fit(value);
		}
	} as unknown as HTMLElement;
}

describe('useZoomTransition()', () => {
	let frames: FrameRequestCallback[];

	beforeEach(() => {
		frames = [];
		jest
			.spyOn(window, 'requestAnimationFrame')
			.mockImplementation(callback => frames.push(callback));
	});

	afterEach(() => jest.restoreAllMocks());

	function runFrames(check: () => void) {
		let time = 0;

		while (frames.length > 0) {
			const frame = frames.shift()!;

			time += 50;
			act(() => frame(time));
			check();
		}
	}

	// A small story's map is little bigger than the view, so a scroll position
	// set before the map grows doesn't fit yet: zooming in drifted off the story.
	it.each([
		['in', 0.6, 1],
		['out', 1, 0.6]
	])(
		'keeps the point in the middle of the view there, zooming %s',
		(_, from, to) => {
			const area = fakeScrollArea(2500, 1000);
			const middle = () => ({
				left: (area.scrollLeft + 500) / drawn,
				top: (area.scrollTop + 500) / drawn
			});
			const {rerender} = render(<Map zoom={from} scrollTarget={area} />);

			area.scrollLeft = 1500 * from - 500;
			area.scrollTop = 1400 * from - 500;
			rerender(<Map zoom={to} scrollTarget={area} />);
			runFrames(() => {
				expect(middle().left).toBeCloseTo(1500);
				expect(middle().top).toBeCloseTo(1400);
			});
			expect(drawn).toBe(to);
			expect(area.scrollLeft).toBeCloseTo(1500 * to - 500);
			expect(area.scrollTop).toBeCloseTo(1400 * to - 500);
		}
	);

	it('stops at the map’s top left edge on each side on its own', () => {
		const area = fakeScrollArea(10000, 1000);
		const {rerender} = render(<Map zoom={1} scrollTarget={area} />);

		// Near the left edge: zooming out would scroll past it on the left only.
		area.scrollLeft = 0;
		area.scrollTop = 4000;
		rerender(<Map zoom={0.3} scrollTarget={area} />);
		runFrames(() => undefined);
		expect(area.scrollLeft).toBe(0);
		expect(area.scrollTop).toBeCloseTo(4500 * 0.3 - 500);
	});
});
