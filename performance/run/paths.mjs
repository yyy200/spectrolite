import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const FILES = `${ROOT}performance/files`;
export const DIST = `${ROOT}web/dist`;
export const RESULTS = `${ROOT}performance/results/mac`;
export const IPHONE = `${ROOT}performance/results/iphone`;
/** Trial runs only check that the scripts work, so git ignores them. */
export const TRIAL = `${ROOT}performance/.trial`;
