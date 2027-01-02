import {createInterface} from 'node:readline';

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
export async function serveTools(serverInfo,tools,invoke){
  const send=msg=>console.log(JSON.stringify({jsonrpc:'2.0',...msg}));
  for await(const line of createInterface({input:process.stdin})){
    let msg;
    try{msg=JSON.parse(line)}
    catch{send({id:null,error:{code:-32700,message:'Parse error'}});continue}
    if(msg?.id===undefined)continue;
    const {method,id,params}=msg;
    if(method==='initialize'){
      const v=params?.protocolVersion;
      send({id,result:{protocolVersion:versions.includes(v)?v:versions[0],capabilities:{tools:{}},serverInfo}});
    }else if(method==='ping')send({id,result:{}});
    else if(method==='tools/list')send({id,result:{tools}});
    else if(method==='tools/call'){
      try{
        if(!tools.some(t=>t.name===params?.name))throw Error('Unknown tool');
        const value=await invoke(params);
        const {sheet,...data}=value;
        const content=[{type:'text',text:JSON.stringify(data)}];
        if(sheet)content.push({type:'image',mimeType:'image/png',data:sheet.toString('base64')});
        send({id,result:{content}});
      }catch(e){send({id,result:{isError:true,content:[{type:'text',text:e.message}]}})}
    }else send({id,error:{code:-32601,message:'Method not found'}});
  }
}
