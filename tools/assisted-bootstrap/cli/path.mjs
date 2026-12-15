import { fileURLToPath } from 'node:url';

// Never fall back to the invoking npm or the machine's global installation.
export const releaseCli = fileURLToPath(new URL('./node_modules/.ndarx-cli/bin/npm-cli.js', import.meta.url));
