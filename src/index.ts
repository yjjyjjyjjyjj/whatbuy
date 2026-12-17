import { createWorker } from './app.ts';

export default createWorker({ fetch: (...args) => fetch(...args), now: Date.now });
