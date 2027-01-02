import {createInterface} from 'node:readline';
import {catalog,createAgent,selectionRequest} from './live.mjs';

const invoke = createAgent(selectionRequest);
const versions = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const send = msg => console.log(JSON.stringify({jsonrpc:'2.0',...msg}));
for await (const line of createInterface({input:process.stdin})) {
  let id = null;
  try {
    const msg = JSON.parse(line);
    if (msg.id === undefined) continue;
    id = msg.id;
    switch (msg.method) {
      case 'initialize': {
        const v = msg.params?.protocolVersion;
        send({id,result:{protocolVersion:versions.includes(v)?v:versions[0],
          capabilities:{tools:{}},serverInfo:{name:'archivox-live',version:'0.4.0'}}});
        break;
      }
      case 'ping': send({id,result:{}}); break;
      case 'tools/list': send({id,result:{tools:catalog}}); break;
      case 'tools/call': {
        try {
          const data = await invoke(msg.params.name,msg.params.arguments);
          send({id,result:{content:[{type:'text',text:JSON.stringify(data)}]}});
        } catch(e) {
          send({id,result:{isError:true,content:[{type:'text',text:e.message}]}});
        }
        break;
      }
      default: send({id,error:{code:-32601,message:'Method not found'}});
    }
  } catch { send({id,error:{code:-32700,message:'Parse error'}}); }
}
