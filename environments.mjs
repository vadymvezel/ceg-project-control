// Separate environments with their own port and database, so trying a change never touches the working data.
// production  — the app people use (port 8765, data/ceg.sqlite, Zoho connected).
// development — a copy for building new features (port 8766, data/dev/).
// test        — a copy for checking a release before it goes to production (port 8767, data/test/).
// Each environment keeps its Zoho authorization files next to its own database, so dev and test start without Zoho access.
export const environments={
 production:{port:8765,dataDir:'data'},
 development:{port:8766,dataDir:'data/dev'},
 test:{port:8767,dataDir:'data/test'}
};
// The environment comes from CEG_ENV or a --env=development argument (npm run dev); production is the default.
const fromArgs=()=>process.argv.find(a=>a.startsWith('--env='))?.slice(6);
export function environment(name=process.env.CEG_ENV||fromArgs()||'production'){
 const env=environments[name];if(!env)throw Error(`Unknown CEG_ENV "${name}". Use ${Object.keys(environments).join(', ')}.`);
 return {name,...env};
}
