// Codex-side local preview only. No network calls or Minecraft writes.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {defaultDir,compose,atomic} from './follow.mjs';

const [, ,file,title]=process.argv;
if(!file)throw Error('Expected preview JSON with base revision and absolute blocks');
const proposal=JSON.parse(await readFile(file,'utf8'));
if(title)proposal.title=title;
const source=JSON.parse(await readFile(join(defaultDir,'selection.json'),'utf8'));
compose(source,proposal);
await atomic(join(defaultDir,'preview.json'),JSON.stringify(proposal));
console.log('已保存选区预览，匹配当前选区时自动显示。',proposal.blocks.length);
