import {serveTools} from './mcp-stdio.mjs';
import {catalog,createAgent,selectionRequest} from './live.mjs';

const invoke=createAgent(selectionRequest);
await serveTools({name:'archivox-live',version:'0.4.0'},catalog,({name,arguments:args})=>invoke(name,args));
