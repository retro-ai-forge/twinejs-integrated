import {
	cleanAreaClass,
	isAreaClass,
	parseHotspots,
	parseLinkBody,
	serializeHotspot,
	serializeLink,
	writeHotspots
} from '../hotspots';

describe('parseLinkBody', () => {
	it('handles every SugarCube link form', () => {
		expect(parseLinkBody('Target')).toEqual({label: 'Target', target: 'Target'});
		expect(parseLinkBody('Display|Target')).toEqual({
			label: 'Display',
			target: 'Target'
		});
		expect(parseLinkBody('Display->Target')).toEqual({
			label: 'Display',
			target: 'Target'
		});
		expect(parseLinkBody('Target<-Display')).toEqual({
			label: 'Display',
			target: 'Target'
		});
		expect(parseLinkBody('Display|Target][$x to 1')).toEqual({
			label: 'Display',
			target: 'Target'
		});
	});
});

describe('serializeLink', () => {
	it('labels a link only when the label adds information', () => {
		expect(serializeLink('Cellar', 'Cellar')).toBe('[[Cellar]]');
		expect(serializeLink('', 'Cellar')).toBe('[[Cellar]]');
		expect(serializeLink('Go down', 'Cellar')).toBe('[[Go down->Cellar]]');
	});
});

describe('parseHotspots', () => {
	it('reads coordinates and link out of <<area>> macros', () => {
		const text =
			'[img[gate.webp]]\n' +
			'<<area 0.00 0.20 0.45 0.80 [[The left door->LeftDoor]]>>\n' +
			'<<area 0.55 0.2 0.45 0.8 [[WallTop]]>>';
		const spots = parseHotspots(text);

		expect(spots).toHaveLength(2);
		expect(spots[0]).toEqual({
			x: 0,
			y: 0.2,
			width: 0.45,
			height: 0.8,
			label: 'The left door',
			target: 'LeftDoor',
			className: ''
		});
		expect(spots[1].target).toBe('WallTop');
	});

	it('reads a class of the writer\'s own after the link, in either quotes', () => {
		const spots = parseHotspots(
			'<<area 0.10 0.20 0.30 0.40 [[Gate]] "glow">>\n' +
				"<<area 0.50 0.20 0.30 0.40 [[Wall]] 'dim-2'>>\n" +
				'<<area 0.10 0.60 0.30 0.30 [[Well]]>>'
		);

		expect(spots.map(s => s.className)).toEqual(['glow', 'dim-2', '']);
		expect(spots[0].target).toBe('Gate');
	});

	it('returns nothing when there are no hotspots', () => {
		expect(parseHotspots('Just [img[x.webp]] and [[a link->Next]]')).toEqual([]);
	});
});

describe('writeHotspots', () => {
	it('round-trips labelled hotspots through parse unchanged', () => {
		const text = '[img[gate.webp]]\nYou face a gate.';
		const spots = [
			{x: 0, y: 0.2, width: 0.45, height: 0.8, label: 'Left', target: 'A', className: ''},
			{x: 0.55, y: 0.2, width: 0.45, height: 0.8, label: 'Right', target: 'B', className: 'glow'}
		];
		const written = writeHotspots(text, spots);

		expect(parseHotspots(written)).toEqual(spots);
		// Narrative and image are preserved.
		expect(written).toContain('[img[gate.webp]]');
		expect(written).toContain('You face a gate.');
	});

	it('writes an unlabelled hotspot as a bare link (label falls back to target)', () => {
		const written = writeHotspots('[img[g.webp]]', [
			{x: 0, y: 0, width: 0.5, height: 1, label: '', target: 'B', className: ''}
		]);

		expect(written).toContain('[[B]]');
		// A bare [[B]] reads back with label === target, SugarCube's own meaning.
		expect(parseHotspots(written)[0]).toMatchObject({label: 'B', target: 'B'});
	});

	it('replaces an existing hotspot block instead of appending', () => {
		const once = writeHotspots('[img[g.webp]]\ntext', [
			{x: 0, y: 0, width: 0.5, height: 1, label: 'L', target: 'A', className: 'glow'}
		]);
		const twice = writeHotspots(once, [
			{x: 0.5, y: 0, width: 0.5, height: 1, label: 'R', target: 'B', className: ''}
		]);

		expect(parseHotspots(twice)).toHaveLength(1);
		expect(parseHotspots(twice)[0].target).toBe('B');
	});

	it('removes all hotspots when given an empty set', () => {
		const text =
			'[img[g.webp]]\n<<area 0 0 1 1 [[All->Next]]>>\nThe rest.';

		expect(writeHotspots(text, [])).not.toContain('<<area');
		expect(writeHotspots(text, [])).toContain('The rest.');
	});
});

describe('an area\'s class', () => {
	it('is written after the link, and left out when there is none', () => {
		const spot = {x: 0.1, y: 0.2, width: 0.3, height: 0.4, label: '', target: 'Gate', className: 'glow'};

		expect(serializeHotspot(spot)).toBe('<<area 0.10 0.20 0.30 0.40 [[Gate]] "glow">>');
		expect(serializeHotspot({...spot, className: ''})).toBe('<<area 0.10 0.20 0.30 0.40 [[Gate]]>>');
	});

	it('keeps only what the story check accepts as it is typed', () => {
		expect(cleanAreaClass('glow')).toBe('glow');
		expect(cleanAreaClass('2 soft glow!')).toBe('softglow');
		expect(cleanAreaClass('x'.repeat(50))).toHaveLength(40);
	});

	it('never takes one of the platform\'s names', () => {
		expect(isAreaClass('glow')).toBe(true);
		expect(isAreaClass('wud-hotspot')).toBe(false);
		expect(isAreaClass('passage')).toBe(false);
		expect(isAreaClass('1glow')).toBe(false);
	});
});
