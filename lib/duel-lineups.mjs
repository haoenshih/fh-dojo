export const nameKey=name=>String(name??'').normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
export const blankSlot=()=>({character_id:'',character_revision:null,skill_ids:[]});
export const blankLineup=()=>({name:'',starter:0,slots:Array.from({length:3},blankSlot)});
export const activeCharacters=rows=>rows.filter(c=>c.status==='active');
export function characterOptions(rows,slots,index){
 const used=new Set(slots.filter((_,i)=>i!==index).map(s=>rows.find(c=>c.id===s.character_id)).filter(Boolean).map(c=>nameKey(c.name)));
 return activeCharacters(rows).filter(c=>!used.has(nameKey(c.name)));
}
export function changeCharacter(lineup,index,character){
 return {...lineup,slots:lineup.slots.map((s,i)=>i===index?(character?{character_id:character.id,character_revision:character.revision,skill_ids:[]}:blankSlot()):s)};
}
export function toggleSkill(slot,skillId,character){
 if(!character||character.status!=='active'||character.id!==slot.character_id||!character.skills.some(s=>s.id===skillId))return slot;
 const ids=slot.skill_ids;
 if(ids.includes(skillId))return {...slot,skill_ids:ids.filter(id=>id!==skillId)};
 if(ids.length>=4)return slot;
 return {...slot,skill_ids:[...ids,skillId]};
}
export function lineupIssues(lineup,rows){
 const errors=[];
 if(!Array.isArray(lineup.slots)||lineup.slots.length!==3)return ['必須選擇三隻角色'];
 if(!Number.isInteger(lineup.starter)||lineup.starter<0||lineup.starter>2)errors.push('請選擇初始上場角色');
 const seen=new Set();
 lineup.slots.forEach((s,i)=>{
  const prefix='角色 '+(i+1)+'：';const c=rows.find(c=>c.id===s.character_id);
  if(!c||c.status!=='active'){errors.push(prefix+'請選擇目前開放使用的角色');return}
  const key=nameKey(c.name);if(seen.has(key))errors.push(prefix+'不可選擇同名角色');seen.add(key);
  if(s.character_revision!==c.revision)errors.push(prefix+'角色已更新，請重新確認招式');
  if(!Array.isArray(s.skill_ids)||s.skill_ids.length!==4||new Set(s.skill_ids).size!==4||s.skill_ids.some(id=>!c.skills.some(x=>x.id===id)))errors.push(prefix+'必須選擇四個不同專屬招式');
 });
 return errors;
}
export function confirmRevision(slot,c){
 if(!c||c.status!=='active'||c.id!==slot.character_id)return slot;
 return {...slot,character_revision:c.revision,skill_ids:slot.skill_ids.filter(id=>c.skills.some(s=>s.id===id))};
}
export function lineupPayload(lineup,rows){
 const name=lineup.name.trim();if(!name||name.length>60)throw Error('請輸入 1～60 字隊伍名稱');
 const issues=lineupIssues(lineup,rows);if(issues.length)throw Error(issues.join('；'));
 return {name,starter:lineup.starter,slots:lineup.slots.map(({character_id,character_revision,skill_ids})=>({character_id,character_revision,skill_ids}))};
}

export function nextLineupName(rows){
 const names=new Set(rows.map(r=>r.name));let i=1;while(names.has('我的編隊 '+i))i++;
 return '我的編隊 '+i;
}
export function lineupSaveIssues(lineup,rows,saved){
 const name=String(lineup.name??'').trim(),errors=[];
 if(!name||name.length>60)errors.push('請輸入 1～60 字編隊名稱');
 else if(saved.some(r=>r.id!==lineup.id&&r.name===name))errors.push('此編隊名稱已存在，請更換名稱');
 return [...errors,...lineupIssues(lineup,rows)];
}
