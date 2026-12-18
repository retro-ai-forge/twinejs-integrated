// Calls in worker threads: the three modes, the time limit, a dying worker, and
// per-run's kept workers.

const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const {EnginePool} = require('../src/pool');
const {buildPage} = require('../src/page');
const {story, party} = require('./helpers');

const plain = buildPage(story({Start: 'Hello $lead.name.[[On|End]]', End: 'x<<set $isEnding to "success">>'}));
// Raw SugarCube, not a story the check would let through: an endless loop.
const endless = buildPage(story({Start: '<<run while (true) {}>>'}));

for (const mode of ['per-run', 'single-use', 'shared']) {
	test(`${mode}: calls run in workers, also several at once`, async () => {
		const pool = new EnginePool({mode, workers: 2, cpuLimitMs: 5000});
		try {
			const answers = await Promise.all(
				[1, 2, 3].map(() => pool.run('start', plain, {party: party()}))
			);
			for (const answer of answers) {
				assert.equal(answer.status, 'ok', answer.message);
				assert.equal(answer.scene.name, 'Start');
			}
		} finally {
			await pool.close();
		}
	});

	test(`${mode}: a call over the time limit answers time_limit, and the next call works`, async () => {
		const pool = new EnginePool({mode, workers: 1, cpuLimitMs: 1500});
		try {
			const stuck = await pool.run('start', endless, {party: party()});
			assert.equal(stuck.status, 'time_limit');
			const after = await pool.run('start', plain, {party: party()});
			assert.equal(after.status, 'ok', after.message);
		} finally {
			await pool.close();
		}
	});
}

test('shared workers are replaced after recycleAfter calls', async () => {
	const pool = new EnginePool({mode: 'shared', workers: 1, recycleAfter: 2, cpuLimitMs: 5000});
	try {
		const first = pool.idle[0];
		await pool.run('start', plain, {party: party()});
		await pool.run('start', plain, {party: party()});
		assert.notEqual(pool.idle[0], first);
		assert.equal((await pool.run('start', plain, {party: party()})).status, 'ok');
	} finally {
		await pool.close();
	}
});

// -- per-run: one kept worker for the calls of one story in one run --

const other = buildPage(story({Start: 'Another story, $lead.name.[[On|End]]', End: 'x<<set $isEnding to "success">>'}));
// Raw SugarCube again: code that gets out of its page through a function the
// engine put on the window (alert is made outside the page) and starts a timer
// in the worker itself, which keeps burning CPU after the page is closed.
const burning = buildPage(story({
	Start: '<<run window.alert.constructor("return setInterval")()(function () { var t = Date.now(); while (Date.now() - t < 30) {} }, 5)>>Hello.[[On|End]]',
	End: 'x'
}));

async function played(pool, html, key) {
	const info = {};
	const answer = await pool.run('start', html, {party: party()}, key, info);
	assert.equal(answer.status, 'ok', answer.message);
	return info;
}

test('per-run: the calls of one run share a kept worker; other runs and stories get their own', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 5000});
	try {
		assert.equal((await played(pool, plain, 'run-aaaa|s1')).kept, false);
		const first = pool.kept.get('run-aaaa|s1').worker;
		const again = await played(pool, plain, 'run-aaaa|s1');
		assert.equal(again.kept, true);
		assert.ok(again.playMs >= 0 && again.waitMs >= 0);
		assert.equal(pool.kept.get('run-aaaa|s1').worker, first);

		assert.equal((await played(pool, plain, 'run-bbbb|s1')).kept, false);
		assert.equal((await played(pool, other, 'run-aaaa|s2')).kept, false);
		assert.equal(pool.kept.size, 3);
		assert.notEqual(pool.kept.get('run-bbbb|s1').worker, first);
		assert.notEqual(pool.kept.get('run-aaaa|s2').worker, first);
	} finally {
		await pool.close();
	}
});

test('per-run: a call without a run gets a fresh worker, never kept', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 5000});
	try {
		assert.equal((await played(pool, plain, null)).kept, false);
		assert.equal((await played(pool, plain, null)).kept, false);
		assert.equal(pool.kept.size, 0);
	} finally {
		await pool.close();
	}
});

test('per-run: while the kept worker is busy, a second call of the run gets a fresh one', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 2, cpuLimitMs: 5000});
	try {
		await played(pool, plain, 'run-aaaa|s1');
		const both = await Promise.all([played(pool, plain, 'run-aaaa|s1'), played(pool, plain, 'run-aaaa|s1')]);
		assert.deepEqual(both.map(i => i.kept).sort(), [false, true]);
		assert.equal(pool.kept.size, 1);
	} finally {
		await pool.close();
	}
});

test('per-run: a kept worker idle too long is ended, and the run gets a fresh one', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 5000, idleMs: 200, idleCheckMs: 50});
	try {
		await played(pool, plain, 'run-aaaa|s1');
		await new Promise(resolve => setTimeout(resolve, 500));
		assert.equal(pool.kept.size, 0);
		assert.equal(pool.ended.idle, 1);
		assert.equal((await played(pool, plain, 'run-aaaa|s1')).kept, false);
	} finally {
		await pool.close();
	}
});

test('per-run: a kept worker that keeps using CPU while idle is ended within a few checks', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 5000, idleCheckMs: 200});
	try {
		await played(pool, burning, 'run-aaaa|s1');
		await played(pool, plain, 'run-bbbb|s1');
		await new Promise(resolve => setTimeout(resolve, 1500));
		assert.equal(pool.ended.idleCpu, 1);
		assert.equal(pool.kept.has('run-aaaa|s1'), false);
		assert.equal(pool.kept.has('run-bbbb|s1'), true, 'a quiet kept worker stays');
	} finally {
		await pool.close();
	}
});

// Out of its page again, now with an endless loop that never gives the worker back.
const stuck = buildPage(story({
	Start: '<<run window.alert.constructor("return setTimeout")()(function () { while (true) {} }, 50)>>Hello.[[On|End]]',
	End: 'x'
}));

test('per-run: a kept worker stuck in an endless loop after its call is ended too', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 5000, idleCheckMs: 200});
	try {
		await played(pool, stuck, 'run-aaaa|s1');
		await new Promise(resolve => setTimeout(resolve, 1500));
		assert.equal(pool.ended.idleCpu, 1);
		assert.equal(pool.kept.size, 0);
		assert.equal((await played(pool, plain, 'run-aaaa|s1')).kept, false);
	} finally {
		await pool.close();
	}
});

test('per-run: a single spike of activity while idle is housekeeping, not a reason to end', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 5000, idleCheckMs: 200});
	try {
		await played(pool, plain, 'run-aaaa|s1');
		const entry = pool.kept.get('run-aaaa|s1');
		// As a check that found the worker busy once, then quiet again.
		entry.hot = pool.hotChecks - 1;
		await new Promise(resolve => setTimeout(resolve, 700));
		assert.equal(pool.ended.idleCpu, 0);
		assert.equal(pool.kept.get('run-aaaa|s1'), entry);
		assert.equal(entry.hot, 0);
	} finally {
		await pool.close();
	}
});

test('per-run: a call over the time limit ends the kept worker', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 1500});
	try {
		await played(pool, plain, 'run-aaaa|s1');
		const stuck = await pool.run('start', endless, {party: party()}, 'run-aaaa|s1');
		assert.equal(stuck.status, 'time_limit');
		assert.equal(pool.kept.size, 0);
		assert.equal((await played(pool, plain, 'run-aaaa|s1')).kept, false);
	} finally {
		await pool.close();
	}
});

test('the time limit counts the call\'s own CPU time: an endless loop ends long before the wall-time backstop', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 500, wallLimitMs: 20000});
	try {
		const info = {};
		const started = Date.now();
		const stuck = await pool.run('start', endless, {party: party()}, null, info);
		assert.equal(stuck.status, 'time_limit');
		assert.match(stuck.message, /over 500 ms of CPU/);
		assert.ok(Date.now() - started < 5000, `ended after ${Date.now() - started} ms`);
		assert.ok(info.cpuMs >= 500, `cpuMs ${info.cpuMs}`);
	} finally {
		await pool.close();
	}
});

test('waiting doesn\'t count against the CPU limit; the wall-time backstop ends a call that waits too long', async () => {
	const pool = new EnginePool({
		mode: 'per-run', workers: 1, cpuLimitMs: 200, wallLimitMs: 1500, workerFile: path.join(__dirname, 'sleepy-worker.js')
	});
	try {
		const info = {};
		const waited = await pool.run('start', '', {sleepMs: 600}, null, info);
		assert.equal(waited.status, 'ok', waited.message);
		assert.ok(info.playMs >= 600 && info.cpuMs < 200, `play ${info.playMs} ms, cpu ${info.cpuMs} ms`);
		const stuck = await pool.run('start', '', {sleepMs: 5000});
		assert.equal(stuck.status, 'time_limit');
		assert.match(stuck.message, /^over 1500 ms$/);
	} finally {
		await pool.close();
	}
});

test('per-run: the CPU limit counts each call on its own, not the kept worker\'s total', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 1000});
	try {
		let total = 0;
		for (let i = 0; i < 20; i++) {
			const info = await played(pool, plain, 'run-aaaa|s1');
			assert.ok(Number.isFinite(info.cpuMs), `cpuMs ${info.cpuMs}`);
			total += info.cpuMs;
		}
		assert.ok(total > 1000, `the calls used ${total} ms of CPU in all`);
	} finally {
		await pool.close();
	}
});

test('per-run: at most keptMax workers are kept, the least recently used idle one goes', async () => {
	const pool = new EnginePool({mode: 'per-run', workers: 1, cpuLimitMs: 5000, keptMax: 2});
	try {
		await played(pool, plain, 'run-aaaa|s1');
		await played(pool, plain, 'run-bbbb|s1');
		await played(pool, plain, 'run-aaaa|s1');
		await played(pool, plain, 'run-cccc|s1');
		assert.deepEqual([...pool.kept.keys()].sort(), ['run-aaaa|s1', 'run-cccc|s1']);
		assert.equal(pool.ended.full, 1);
	} finally {
		await pool.close();
	}
});

// The process's memory as the guard reads it is made up here: a real instance
// gets there with stories near the 512 KB limit (about 100 MB per kept worker).
async function freed(pool) {
	for (let i = 0; i < 100 && pool.freeing; i++) {
		await new Promise(resolve => setTimeout(resolve, 20));
	}
	assert.equal(pool.freeing, false, 'the ended worker exited');
}

test('per-run: over the memory guard, the least recently used idle kept worker goes', async () => {
	let rss = 300;
	const pool = new EnginePool({
		// Only a call's end runs the guard here, not the checks every second.
		mode: 'per-run', workers: 1, cpuLimitMs: 5000, memoryGuardMb: 500, rssMb: () => rss, idleCheckMs: 60000,
		// Ending one worker brings the process back under the guard.
		onEnded: reason => {
			if (reason === 'memory') {
				rss = 400;
			}
		}
	});
	try {
		await played(pool, plain, 'run-aaaa|s1');
		await played(pool, plain, 'run-bbbb|s1');
		await played(pool, plain, 'run-cccc|s1');
		assert.equal(pool.ended.memory, 0);
		rss = 600;
		await played(pool, plain, 'run-aaaa|s1');
		await freed(pool);
		assert.deepEqual([...pool.kept.keys()].sort(), ['run-aaaa|s1', 'run-cccc|s1']);
		assert.equal(pool.ended.memory, 1);
		// The run whose worker went plays on with a fresh one.
		const info = await played(pool, plain, 'run-bbbb|s1');
		assert.equal(info.kept, false);
	} finally {
		await pool.close();
	}
});

test('per-run: while still over the memory guard, idle kept workers go one at a time', async () => {
	let rss = 300;
	const pool = new EnginePool({
		mode: 'per-run', workers: 1, cpuLimitMs: 5000, memoryGuardMb: 500, rssMb: () => rss, idleCheckMs: 60000
	});
	try {
		await played(pool, plain, 'run-aaaa|s1');
		await played(pool, plain, 'run-bbbb|s1');
		await played(pool, plain, 'run-cccc|s1');
		rss = 600;
		await played(pool, plain, 'run-aaaa|s1');
		// One ended so far: the next waits until its thread has exited.
		assert.equal(pool.ended.memory, 1);
		assert.equal(pool.freeing, true);
		assert.deepEqual([...pool.kept.keys()].sort(), ['run-aaaa|s1', 'run-cccc|s1']);
		// Still over once it has: the next least recently used goes, and so on.
		for (let i = 0; i < 100 && pool.kept.size > 0; i++) {
			await new Promise(resolve => setTimeout(resolve, 20));
		}
		await freed(pool);
		assert.equal(pool.kept.size, 0);
		assert.equal(pool.ended.memory, 3);
	} finally {
		await pool.close();
	}
});
