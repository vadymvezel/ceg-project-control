// Runs all tests on PostgreSQL (PGlite in memory, no server needed). `npm test` runs them on SQLite.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const r=spawnSync(process.execPath,['--test','tests/*.test.mjs'],{cwd:fileURLToPath(new URL('..',import.meta.url)),stdio:'inherit',env:{...process.env,CEG_TEST_DB:'pglite'}});
process.exit(r.status??1);
