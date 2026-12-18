// A stand-in for src/worker.js in the pool tests: answers after waiting
// `request.sleepMs` without using CPU, as a call does on a busy instance (or
// one stuck waiting), to test which time the time limit counts.

const {parentPort} = require('worker_threads');

parentPort.on('message', ({id, request}) => {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, request.sleepMs);
	parentPort.postMessage({id, answer: {status: 'ok', engineVersion: 'test'}});
});
parentPort.postMessage({ready: true});
