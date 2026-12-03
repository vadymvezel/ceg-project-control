import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join,resolve } from 'node:path';
import { createStore } from './store.mjs';
import { importSnapshot } from './snapshot.mjs';
const path=process.argv[2];
if(!path){console.error('Usage: node import-snapshot.mjs <verified-snapshot.json>');process.exit(1);}
const bytes=readFileSync(resolve(path)),snapshot=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
const store=createStore(process.env.CEG_DB||join(fileURLToPath(new URL('./',import.meta.url)),'data','ceg.sqlite'));
try{console.log(JSON.stringify(importSnapshot(store,snapshot,createHash('sha256').update(bytes).digest('hex')),null,2));}finally{store.db.close();}
