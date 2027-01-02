// Windows-only disposable test servers. Production MCP clients never launch Java.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const fixtures={
  demo:{folder:'ax-server',port:18767,heap:3},
  pack:{folder:'dx-server',port:18769,heap:8},
  studio:{folder:'dx-studio',port:18778,heap:6,camera:true},
  alpine:{folder:'dx-alpine',port:18778,heap:9,camera:true}
};

// Reject conflicting duplicate settings, including alternate Java property separators.
export function checkFixture(name,properties){
  const expected={'server-ip':'127.0.0.1','level-type':name==='alpine'?'minecraft:normal':'minecraft:flat'};
  if(fixtures[name].camera)Object.assign(expected,{
    'server-port':'25590','max-players':'1',gamemode:'spectator','online-mode':'false'
  });
  const lines=properties.split(/\r?\n/).map(s=>s.trimStart());
  for(const [key,value] of Object.entries(expected)){
    const rows=lines.filter(s=>s===key||s.startsWith(key)&&/^[=:\s]/.test(s.slice(key.length)));
    if(rows.length!==1||rows[0].replace('\\:',':')!==key+'='+value)
      throw Error(name+' requires an isolated test server with '+key+'='+value);
  }
}

export async function startFixture(name,{directory,world,hosts,cathedral,mcp}={},launch=spawn){
  const {folder,port,heap,camera}=fixtures[name];
  const cwd=resolve(directory||'../'+folder);
  checkFixture(name,await readFile(join(cwd,'server.properties'),'utf8'));
  const dir=camera?resolve(process.env.ARCHIVOX_CAMERA_DIR||'../dx-client/archivox-camera'):undefined;
  if(camera)await mkdir(dir,{recursive:true});
  process.env.ARCHIVOX_TOKEN=randomBytes(32).toString('hex');
  process.env.ARCHIVOX_PORT=String(port);
  const keys=['SystemRoot','Path','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ARCHIVOX_PORT','ARCHIVOX_TOKEN'];
  const env=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  if(cathedral)env.ARCHIVOX_CATHEDRAL=cathedral;
  const java=process.env.JAVA_HOME?join(process.env.JAVA_HOME,'bin/java.exe'):'java';
  const args=['-Xmx'+heap+'G','-Dfile.encoding=UTF-8','-Dstdout.encoding=UTF-8','-Dstderr.encoding=UTF-8','-Duser.language=en','-Djava.awt.headless=true'];
  if(camera)args.push('-Xms1G');
  if(name==='pack')args.push('-Xms2G');
  if(camera||hosts)args.push('-Djdk.net.hosts.file=local.hosts');
  args.push('@libraries/net/neoforged/neoforge/21.1.248/win_args.txt','nogui');
  if(world)args.push('--world',world);
  const server=launch(java,args,{cwd,env,windowsHide:true,stdio:['pipe',mcp?2:'inherit','inherit']});
  server.stdin.on('error',()=>{}); // EPIPE if Java shuts down before a queued save.
  await once(server,'spawn');
  const stop=new AbortController();
  const send=line=>{if(!stop.signal.aborted)server.stdin.write(line+'\n')};
  function shutdown(){
    if(!stop.signal.aborted)server.stdin.end('stop\n');
    stop.abort();
  }
  process.once('SIGINT',shutdown);
  const end=once(server,'exit').finally(()=>{
    process.off('SIGINT',shutdown);
    stop.abort();
  });
  const close=()=>{shutdown();return end};
  async function ready(probe,seconds){
    for(let i=0;i<seconds&&!stop.signal.aborted;i++){
      try{await probe();if(!stop.signal.aborted)return}catch{await wait(1000)}
    }
    throw Error(name+' test server unavailable');
  }
  return {cwd,dir,server,send,signal:stop.signal,ready,close};
}

// Keep the synthetic terrain identical between simulated and in-game reviews.
export function plantBirches(send){
  send('fill 0 -57 0 1 -57 31 minecraft:water');
  for(const [x,z] of [[4,4],[27,5],[26,27]]){
    send('fill '+x+' -56 '+z+' '+x+' -53 '+z+' minecraft:birch_log');
    send('fill '+(x-2)+' -52 '+(z-2)+' '+(x+2)+' -50 '+(z+2)+' minecraft:birch_leaves[persistent=true]');
  }
}
