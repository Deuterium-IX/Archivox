import {codexDesign} from './architect.mjs';
import {withReference} from './reference.mjs';

export function cathedralFlight(scan,trial){
  const [x,y,z]=trial.summary.origin;
  function pose(a,b,c,yaw,pitch,night,label){
    return {x:x+a+.5,y:y+b,z:z+c+.5,yaw,pitch,night,label};
  }
  return [
    pose(55,22,-43,23,-7,false,'教堂与前庭'),
    pose(25,2,16,0,-12,false,'中殿与祭坛'),
    pose(2,25,-44,-18,-4,true,'双塔夜景'),
    pose(25,3,53,180,-16,true,'夜间回望玫瑰窗')
  ];
}
export function details(blocks,actions){
  const cells=new Map(blocks.map(b=>[b.slice(0,3).join(),b]));
  for(const action of actions){
    for(const [key,[x,y,z,s]] of cells){
      const a=Math.abs(x-25);
      let mat;
      if(action==='rose'&&[11,64].includes(z)&&y>=16&&y<=26&&s.endsWith('_stained_glass')&&(x+y)%3===0)mat='magenta_stained_glass';
      if(action==='runner'&&y===0&&a===1&&z>=13&&z<=53&&z%3!==0)mat=z%3===1?'yellow_terracotta':'red_terracotta';
      if(action==='lights'&&y===0&&a===2&&z>=12&&z<=54&&z%3===0)mat='glowstone';
      if(action==='court'&&z<10&&y===0&&a<=4&&(a===4||a+z===4||a===z-4))mat='smooth_quartz';
      if(action==='choir'&&z===62&&a>=3&&a<=7&&y>2&&y<13&&s.includes('quartz_pillar')&&y%3===0)mat='gold_block';
      if(action==='spire'&&z<23&&y>=44&&y%6===0&&s.includes('quartz')&&x%3===0)mat='gold_block';
      if(action==='arch'&&z===10&&y>2&&y<15&&a<=5&&s.includes('quartz')&&(a+y)%3===0)mat='smooth_sandstone';
      if(action==='uplights'&&y===0&&z<=10&&z>=6&&a>=6&&a<=14&&a%4===0&&z===7)mat='sea_lantern';
      if(mat)cells.set(key,[x,y,z,'minecraft:'+mat]);
    }
  }
  return [...cells.values()];
}
export function clearAisle(blocks){
  const at=new Map(blocks.map(([x,y,z,s])=>[[x,y,z].join(),s]));
  for(let z=0;z<=54;z++){
    if(!at.has('25,0,'+z)||at.has('25,1,'+z)||at.has('25,2,'+z))throw Error('中轴道路不通 z='+z);
  }
}
export async function review(versions,image,wish,model=codexDesign,edits){
  const last=versions.length===3;
  const prompt='你是 Minecraft 建筑摄影评委。愿望 '+JSON.stringify(wish)+'。逐一对照参考与实拍。每张四格图左上日景外观、右上中殿、左下夜间、右下朝入口看玫瑰窗。按图片顺序评价每个版本，考虑比例、窗花、祭坛、座椅、庭院和夜间采光。'+
    '返回 JSON {"ratings":[{"beauty":85,"fit":80,"comment":"中文实拍证据","suggestion":"中文建议"}],"edits":["lights","rose"]}。fit 是参考相似度与场地融合。均为0到100。'+
    (last?'最终统一评分，无需 edits。':'根据最新实拍选择两种有效优化，已使用 '+versions.at(-1).actions.join(',')+(edits||'。仅能选 lights 走道嵌灯、rose 彩窗加紫色、runner 地毯织边、court 前庭镶边、choir 管风琴金饰、spire 塔尖金饰、arch 门拱色阶、uplights 前庭灯。避免重复。'));
  for(let i=0;i<2;i++){
    const raw=await withReference(image,model)(prompt+'共 '+versions.length+' 幅四格图，每幅对应一条评分。',versions.map(t=>t.sheet));
    try{
      const data=JSON.parse(raw);
      if(data.ratings.length!==versions.length||!data.ratings.every(r=>[r.beauty,r.fit].every(n=>Number.isFinite(n)&&n>=0&&n<=100)&&typeof r.comment==='string'&&r.comment&&typeof r.suggestion==='string'))continue;
      if(!last&&(!Array.isArray(data.edits)||!data.edits.length))continue;
      data.ratings.forEach((r,j)=>{
        const t=versions[j];
        const {beauty,fit,comment,suggestion}=r;
        Object.assign(t.visual,{beauty,fit,comment,suggestion});
        t.score=Math.round((.35*t.structuralScore+.4*beauty+.25*fit)*10)/10;
        t.history.push({round:versions.length-1,beauty,fit,comment,suggestion,score:t.score});
      });
      return last?[]:data.edits.slice(0,2);
    }catch{}
  }
  throw Error('未获取有效实拍评分');
}
