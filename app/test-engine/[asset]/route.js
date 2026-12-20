// Static, allowlisted assets only. No connection to Supabase or user data.
import {readFile} from 'node:fs/promises';
import path from 'node:path';
export const dynamic='force-static';
export const dynamicParams=false;
const dist=['index.js','chunk-5PTOP5DE.js','chunk-7O2IVZZB.js','chunk-AU4IILKL.js','chunk-HBCPSGEM.js','chunk-NCFQC66Q.js','chunk-OANWZUZO.js','chunk-PURHYGXJ.js','chunk-PWZJGQNL.js','chunk-TJQEADO5.js','initdb.js','pglite.js','initdb.wasm','pglite.wasm','pglite.data'];
// Keep the complete transitive first-party module graph here. The test-lab
// asset test resolves actual ES imports and runs the exported worker bytes.
const modules=['test-lab-worker.mjs','test-lab-engine.mjs','tournament.mjs','duel-catalog.mjs','duel-battle.mjs','duel-effects.mjs','duel-v242.mjs','duel-mastery.mjs','duel-energy.mjs','duel-advanced.mjs','test-lab-advanced.mjs'];
const migrations=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql','upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v2622.sql','upgrade-v2623.sql','upgrade-v2629.sql','upgrade-v2630.sql'];
export function generateStaticParams(){return [...dist,...modules,'schema.txt'].map(asset=>({asset}));}
export async function GET(_request,{params}){
 const {asset}=await params;
 let body,type;
 if(asset==='schema.txt'){body=(await Promise.all(migrations.map(f=>readFile(path.join(process.cwd(),'supabase',f),'utf8')))).join('\n');type='text/plain; charset=utf-8'}
 else if(modules.includes(asset)){body=await readFile(path.join(process.cwd(),'lib',asset),'utf8');
  // The versioned URLs are only for the app-owned modules, not vendor chunks.
  body=body.replace(/(['"])(\.\/[a-zA-Z0-9._-]+\.mjs)\1/g,(all,q,relative)=>modules.includes(relative.slice(2))?q+relative+'?v=2630'+q:all);
  type='text/javascript; charset=utf-8'}
 else if(dist.includes(asset)){body=await readFile(path.join(process.cwd(),'node_modules','@electric-sql','pglite','dist',asset));type=asset.endsWith('.wasm')?'application/wasm':asset.endsWith('.data')?'application/octet-stream':'text/javascript; charset=utf-8'}
 else return new Response('Not found',{status:404});
 return new Response(body,{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age=0, must-revalidate'}});
}
