// Runs engine calls in worker threads, with a time and a memory limit
// (ARCHITECTURE.md "Engines"):
//
//   per-run (both engines, decided 2026-12-17): the calls of one story in one
//     run share a worker, kept between them, so a story can spoil only the
//     rest of its own run, never another run's or another story's. The caller
//     names the run (`key`: the control layer's opaque run token with the
//     snapshot id). A call without a key, or for a kept worker that is busy,
//     gets a fresh worker that is ended afterwards, as in single-use. A kept
//     worker is ended when it has been idle for `idleMs`; when it keeps using
//     CPU while idle (busy more than `idleCpuShare` of the time in `hotChecks`
//     checks in a row: story code that got out of its page could otherwise
//     burn the instance's CPU between clicks; a single spike is housekeeping,
//     measured on 2026-12-17 at up to about 100 ms in a one-second check); after
//     a call that didn't end well (time_limit, story_error, too_large); after
//     `recycleAfter` calls; when more than `keptMax` are kept, the least
//     recently used idle one first; and when the process holds more than
//     `memoryGuardMb` in all (the instance's memory limit counts megabytes,
//     not workers: a kept worker of a story at the 512 KB limit holds about
//     100 MB, of the small test story about 70, measured 2026-12-18), the
//     least recently used idle one too, one at a time, the next once the
//     last has exited. Every call still restores the state the caller sends:
//     the worker's memory decides nothing.
//   single-use (both engines from 2026-12-06 to 12-17): every call gets a
//     fresh worker, ended afterwards, so a story can only damage its own call.
//     A few workers are started in advance, so the call doesn't wait for one.
//   shared (no longer deployed): a fixed number of workers play many calls
//     each and are replaced after `recycleAfter` calls (the process grows
//     slowly, measured 2026-11-19). Kept and tested, unused.
//
// A call over its time limit ends its worker: the answer is time_limit. The
// limit counts the worker's own CPU time (`cpuLimitMs`, 3 s, decided
// 2026-12-18), which a busy instance doesn't stretch: on `engine-live` two
// calls of a small story took over 2 s of wall time while their instance was
// busy starting workers, and that limit then counted wall time. A wall-time
// backstop (`wallLimitMs`, 10 s) ends a call that waits without using CPU. A
// worker that dies (out of memory, a crash) answers story_error. Each worker is
// a separate JavaScript world (V8 isolate); the whole process runs under Node's
// permission model (no child processes, files read only below the engine).

const os = require('os');
const path = require('path');
const {Worker} = require('worker_threads');
const {ENGINE_VERSION} = require('./version');

const WORKER_FILE = path.join(__dirname, 'worker.js');
// Answers after which a kept worker plays on; any other ends it.
const HEALTHY = new Set(['ok', 'refused', 'check']);

class EngineWorker {
	constructor(memoryMb, workerFile = WORKER_FILE) {
		this.calls = 0;
		this.dead = false;
		this.pending = null;
		this.worker = new Worker(workerFile, {
			resourceLimits: {maxOldGenerationSizeMb: memoryMb, maxYoungGenerationSizeMb: 32},
			stdout: false,
			stderr: false
		});
		this.ready = new Promise(resolve => {
			const onReady = message => {
				if (message && message.ready) {
					this.worker.off('message', onReady);
					resolve(true);
				}
			};
			this.worker.on('message', onReady);
			this.worker.once('exit', () => resolve(false));
		});
		this.worker.on('message', message => {
			if (this.pending && message && message.id === this.pending.id) {
				const {finish} = this.pending;
				finish(message.answer);
			}
		});
		this.worker.on('error', error => this.fail(`the engine worker failed: ${error.message}`));
		this.worker.on('exit', () => {
			this.dead = true;
			this.fail('the engine worker stopped');
		});
	}

	fail(message) {
		if (this.pending) {
			const {finish} = this.pending;
			finish({status: 'story_error', engineVersion: ENGINE_VERSION, message});
		}
	}

	/**
	 * Plays a call within `limits`: `cpuMs` of the worker's own CPU time,
	 * checked every `checkMs`, and `wallMs` in all. Leaves the CPU time the
	 * call used in `cpuMs`.
	 */
	async run(id, call, html, request, limits, onStart = () => {}) {
		if (!(await this.ready) || this.dead) {
			return {status: 'story_error', engineVersion: ENGINE_VERSION, message: 'the engine worker did not start'};
		}
		this.calls += 1;
		this.cpuMs = null;
		const before = await this.cpuTime();
		onStart();
		return new Promise(resolve => {
			// This call's own flag: a check still on its way when the call ends
			// must not end the next call of a kept worker.
			let settled = false;
			let seen = 0;
			const over = message => {
				finish({status: 'time_limit', engineVersion: ENGINE_VERSION, message});
				this.end();
			};
			const wall = setTimeout(() => over(`over ${limits.wallMs} ms`), limits.wallMs);
			const check = setInterval(async () => {
				const now = await this.cpuTime();
				if (settled || now === null || before === null) {
					return;
				}
				seen = now - before;
				if (seen > limits.cpuMs) {
					over(`over ${limits.cpuMs} ms of CPU`);
				}
			}, limits.checkMs);
			const finish = async answer => {
				if (settled) {
					return;
				}
				settled = true;
				this.pending = null;
				clearTimeout(wall);
				clearInterval(check);
				const after = await this.cpuTime();
				this.cpuMs = Math.round(after !== null && before !== null ? after - before : seen);
				resolve(answer);
			};
			this.pending = {id, finish};
			this.worker.postMessage({id, call, html, request});
		});
	}

	/** The worker's own CPU time so far, in ms; null once it has ended. */
	async cpuTime() {
		try {
			const {user, system} = await this.worker.cpuUsage();
			return (user + system) / 1000;
		} catch {
			return null;
		}
	}

	/** Resolves once the worker's thread has exited. */
	end() {
		this.dead = true;
		return this.worker.terminate().catch(() => {});
	}
}

class EnginePool {
	constructor({
		mode = 'shared',
		workers = Math.max(1, (os.availableParallelism ? os.availableParallelism() : os.cpus().length)),
		spare = 1,
		recycleAfter = 300,
		cpuLimitMs = 3000,
		wallLimitMs = 10000,
		cpuCheckMs = 100,
		memoryMb = 256,
		idleMs = 120000,
		keptMax = 8,
		idleCpuShare = 0.2,
		hotChecks = 3,
		idleCheckMs = 1000,
		memoryGuardMb = Infinity,
		rssMb = () => process.memoryUsage.rss() / 1048576,
		workerFile = WORKER_FILE,
		onEnded = () => {}
	} = {}) {
		if (!['shared', 'single-use', 'per-run'].includes(mode)) {
			throw new Error(`unknown worker mode ${mode}`);
		}
		// The time limit reads a worker's own CPU time (Node 22.19 or newer).
		if (typeof Worker.prototype.cpuUsage !== 'function') {
			throw new Error('the engine needs worker.cpuUsage() (Node 22.19 or newer) for its time limit');
		}
		this.limits = {cpuMs: cpuLimitMs, wallMs: wallLimitMs, checkMs: cpuCheckMs};
		Object.assign(this, {
			mode, spare, recycleAfter, memoryMb, idleMs, keptMax, idleCpuShare, hotChecks, memoryGuardMb, rssMb, workerFile, onEnded
		});
		this.nextId = 0;
		this.queue = [];
		this.closed = false;
		// A worker ended for memory that hasn't exited yet: the memory guard waits.
		this.freeing = false;
		// What happened to kept workers, for the health check and the tests.
		this.ended = {idle: 0, idleCpu: 0, full: 0, memory: 0};
		if (mode === 'shared') {
			this.idle = Array.from({length: workers}, () => this.newWorker());
		} else {
			this.maxRunning = workers;
			this.running = 0;
			this.spares = Array.from({length: spare}, () => this.newWorker());
		}
		if (mode === 'per-run') {
			this.kept = new Map();
			this.watch = setInterval(() => this.checkKept(), idleCheckMs);
			this.watch.unref();
		}
	}

	newWorker() {
		return new EngineWorker(this.memoryMb, this.workerFile);
	}

	/**
	 * Plays a call. `key` names the run's worker (per-run only; null for none).
	 * `info`, when given, is filled in: `kept` (a kept worker played it), `waitMs`
	 * (queued and waiting for the worker to be ready), `playMs` (the call
	 * itself), `cpuMs` (the CPU time it used: what the time limit counts).
	 */
	run(call, html, request, key = null, info = null) {
		if (this.closed) {
			return Promise.resolve({status: 'story_error', engineVersion: ENGINE_VERSION, message: 'the engine is shutting down'});
		}
		return new Promise(resolve => {
			this.queue.push({call, html, request, resolve, key, info, queuedAt: Date.now()});
			this.next();
		});
	}

	next() {
		while (this.queue.length) {
			const job = this.queue[0];
			const worker = this.takeWorker(job);
			if (!worker) {
				return;
			}
			this.queue.shift();
			this.nextId += 1;
			let startedAt = Date.now();
			worker
				.run(this.nextId, job.call, job.html, job.request, this.limits, () => {
					startedAt = Date.now();
				})
				.then(answer => {
					if (job.info) {
						Object.assign(job.info, {
							kept: job.reused === true, waitMs: startedAt - job.queuedAt, playMs: Date.now() - startedAt, cpuMs: worker.cpuMs
						});
					}
					job.resolve(answer);
					this.giveBack(worker, job, answer);
				});
		}
	}

	takeWorker(job) {
		if (this.mode === 'shared') {
			return this.idle.shift() || null;
		}
		if (this.running >= this.maxRunning) {
			return null;
		}
		this.running += 1;
		if (this.mode === 'per-run' && job.key) {
			let entry = this.kept.get(job.key);
			if (entry && !entry.busy && entry.worker.dead) {
				// Died while idle (out of memory, a crash): replaced below.
				this.kept.delete(job.key);
				entry = undefined;
			}
			if (entry && !entry.busy) {
				entry.busy = true;
				job.reused = true;
				return entry.worker;
			}
			// Kept for this run but busy (a second call at once): a fresh worker
			// for this call only. None kept yet: a fresh one, kept afterwards.
			job.keepAs = entry ? null : job.key;
		}
		// The replacement is started once this call is done (giveBack), so it
		// doesn't take CPU from the call (engine-test has a single vCPU).
		return this.spares.shift() || this.newWorker();
	}

	giveBack(worker, job, answer) {
		if (this.mode === 'per-run') {
			this.running -= 1;
			const healthy = !worker.dead && HEALTHY.has(answer.status) && worker.calls < this.recycleAfter && !this.closed;
			if (job.reused) {
				const entry = this.kept.get(job.key);
				if (healthy && entry && entry.worker === worker) {
					this.rest(entry);
				} else {
					this.forget(job.key, worker);
				}
			} else if (job.keepAs && healthy && !this.kept.has(job.keepAs)) {
				const entry = {worker, busy: false};
				this.rest(entry);
				this.kept.set(job.keepAs, entry);
			} else {
				worker.end();
			}
			this.trimKept();
			this.trimMemory();
			this.refillSpares();
			this.next();
			return;
		}
		if (this.mode === 'shared') {
			if (worker.dead || worker.calls >= this.recycleAfter) {
				worker.end();
				if (!this.closed) {
					this.idle.push(new EngineWorker(this.memoryMb));
				}
			} else {
				this.idle.push(worker);
			}
		} else {
			worker.end();
			this.running -= 1;
			this.refillSpares();
		}
		this.next();
	}

	refillSpares() {
		if (!this.closed && this.spares.length < this.spare) {
			this.spares.push(this.newWorker());
		}
	}

	/** A kept worker done with a call: idle from now, its CPU use counted from here. */
	rest(entry) {
		entry.busy = false;
		entry.usedAt = Date.now();
		entry.hot = 0;
		entry.cpu = entry.worker.worker.performance.eventLoopUtilization();
	}

	/** Resolves once the worker's thread has exited. */
	forget(key, worker) {
		if (this.kept.get(key)?.worker === worker) {
			this.kept.delete(key);
		}
		return worker.end();
	}

	/** The least recently used idle kept worker: [key, entry], or null. */
	oldestIdle() {
		let oldest = null;
		for (const [key, entry] of this.kept) {
			if (!entry.busy && (!oldest || entry.usedAt < oldest[1].usedAt)) {
				oldest = [key, entry];
			}
		}
		return oldest;
	}

	/** At most keptMax kept: the least recently used idle ones go first. */
	trimKept() {
		while (this.kept.size > this.keptMax) {
			const oldest = this.oldestIdle();
			if (!oldest) {
				return;
			}
			this.ended.full += 1;
			this.onEnded('full', {});
			this.forget(oldest[0], oldest[1].worker);
		}
	}

	/**
	 * Over memoryGuardMb (the whole process, all its workers): the least
	 * recently used idle kept worker goes. One at a time: the process shows the
	 * memory as free only once the worker's thread has exited, so the next
	 * check waits for that instead of ending every idle worker at once.
	 */
	trimMemory() {
		if (this.freeing || this.closed || !Number.isFinite(this.memoryGuardMb)) {
			return;
		}
		const rss = this.rssMb();
		if (rss <= this.memoryGuardMb) {
			return;
		}
		const oldest = this.oldestIdle();
		if (!oldest) {
			return;
		}
		this.ended.memory += 1;
		this.onEnded('memory', {rssMb: Math.round(rss)});
		this.freeing = true;
		this.forget(oldest[0], oldest[1].worker).then(() => {
			this.freeing = false;
			this.trimMemory();
		});
	}

	/** Ends kept workers idle too long, or that keep using CPU while idle. */
	checkKept() {
		const now = Date.now();
		for (const [key, entry] of this.kept) {
			if (entry.busy) {
				continue;
			}
			if (entry.worker.dead) {
				this.kept.delete(key);
				continue;
			}
			if (now - entry.usedAt > this.idleMs) {
				this.ended.idle += 1;
				this.onEnded('idle', {});
				this.forget(key, entry.worker);
				continue;
			}
			const used = entry.worker.worker.performance.eventLoopUtilization(entry.cpu);
			entry.cpu = entry.worker.worker.performance.eventLoopUtilization();
			entry.hot = used.utilization > this.idleCpuShare ? entry.hot + 1 : 0;
			if (entry.hot >= this.hotChecks) {
				this.ended.idleCpu += 1;
				this.onEnded('idleCpu', {busy: Math.round(used.utilization * 100) / 100, sinceCallMs: now - entry.usedAt});
				this.forget(key, entry.worker);
			}
		}
		this.trimMemory();
	}

	async close() {
		this.closed = true;
		if (this.watch) {
			clearInterval(this.watch);
		}
		for (const worker of [...(this.idle || []), ...(this.spares || []), ...[...(this.kept || new Map()).values()].map(e => e.worker)]) {
			worker.end();
		}
		if (this.kept) {
			this.kept.clear();
		}
	}
}

module.exports = {EnginePool};
