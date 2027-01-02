// Serve a normal production build of upstream Studio with its original Web Relay.
import {readStudioBuild,createWebRelay} from '../apps/web/server.mjs';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';

const dist=join(import.meta.dirname,'dist');
const cwd=join(import.meta.dirname,'../apps/studio');
if(!existsSync(join(dist,'index.html')) || process.argv.includes('--rebuild')){
  const {status}=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',dist,'--emptyOutDir'],{cwd,stdio:'inherit'});
  if(status)process.exit(status);
}
const app=createWebRelay({port:4194,serveUi:await readStudioBuild(dist)});
app.server.once('listening',()=>console.log('Archivox Studio · http://127.0.0.1:4194/'));
app.listen();
