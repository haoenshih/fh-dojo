import {validateCharacter} from './duel-catalog.mjs';

// Validate the same data as the original editor, without changing any rules.
// Project a failing skill into smaller slices to locate the relevant section.
export function catalogValidationIssue(character){
 const issue=(page,section,error)=>({page,section,message:error.message||String(error)});
 const draft={...character,status:['active','banned'].includes(character.status)?'draft':character.status,skills:[]};
 try{validateCharacter(draft)}catch(error){return issue(/弱點|養成|屬性/.test(error.message)?'appearance':'profile','general',error)}
 try{validateCharacter(character);return null}catch(error){
  if(character.skills.length>10||(['active','banned'].includes(character.status)&&character.skills.length<7)||new Set(character.skills.map(s=>s.id)).size!==character.skills.length)return issue('profile','general',error);
  for(const s of character.skills){
   try{validateCharacter({...draft,skills:[s]},character.skills)}catch(skillError){
    // Match cross-section errors to their relevant editor; then isolate each group.
    if(/屬性追加的骰面條件/.test(skillError.message))return issue(s.id,'extra',skillError);
    if(/指定屬性加傷無效/.test(skillError.message))return issue(s.id,'base',skillError);
    const blank={...s,base_effects:[],extra_effects:[],outcomes:[],requirements:[],element_bonus:null};
    for(const [section,probe] of [
     ['general',blank],
     ['requirements',{...blank,requirements:s.requirements}],
     ['base',{...blank,base_effects:s.base_effects,element_bonus:s.element_bonus?{...s.element_bonus,trigger:'base'}:null}],
     ['extra',{...blank,extra_effects:s.extra_effects}],
     ['outcomes',{...blank,outcomes:s.outcomes}]
    ]){
     try{validateCharacter({...draft,skills:[probe]},character.skills)}catch{return issue(s.id,section,skillError)}
    }
    return issue(s.id,'general',skillError);
   }
  }
  return issue('profile','general',error);
 }
}
