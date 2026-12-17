// Original synthesized audio; presentation only. No randomness decides game outcomes.
export const MEDIA_KEY='fh-duel-media-v1';
export const DEFAULT_MEDIA=Object.freeze({sound:true,music:false,vibration:false,volume:45,musicVolume:22});
const clamp=(v,d)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.min(100,v)):d;
export function mediaPrefs(value){
 const v=value&&typeof value==='object'?value:{};
 return {sound:typeof v.sound==='boolean'?v.sound:DEFAULT_MEDIA.sound,music:typeof v.music==='boolean'?v.music:DEFAULT_MEDIA.music,vibration:typeof v.vibration==='boolean'?v.vibration:DEFAULT_MEDIA.vibration,volume:clamp(v.volume,DEFAULT_MEDIA.volume),musicVolume:clamp(v.musicVolume,DEFAULT_MEDIA.musicVolume)};
}
export function mediaCue(cue){
 if(!cue||!['hit','miss','swap','forced_swap'].includes(cue.kind))return {sounds:[],vibration:[]};
 const sounds=[{name:cue.kind==='forced_swap'?'swap':cue.kind,at:0}];
 if(typeof cue.dice==='boolean')sounds.push({name:cue.dice?'diceYes':'diceNo',at:.34});
 if(Object.values(cue.sides||{}).some(s=>s.changes?.some(c=>c.ko)))sounds.push({name:'ko',at:.62});
 if(cue.turn)sounds.push({name:'turn',at:.86});
 if(cue.result)sounds.push({name:cue.result,at:1.05});
 return {sounds,vibration:cue.result==='victory'?[45,50,45]:cue.kind==='hit'?[35]:cue.kind==='miss'?[15]:[18,35,18]};
}
// Each tuple contains MIDI note, duration seconds, offset seconds and oscillator type.
// These melodies and tones are bespoke, not taken from existing games.
export const SOUND_NOTES={
 intro:[[55,.12,0,'triangle'],[62,.12,.13,'triangle'],[67,.25,.27,'square'],[74,.24,.52,'triangle']],
 hit:[[48,.08,0,'sawtooth'],[38,.15,.08,'triangle']],
 miss:[[63,.09,0,'triangle'],[52,.15,.11,'triangle']],
 swap:[[50,.08,0,'triangle'],[57,.08,.09,'triangle'],[62,.12,.18,'triangle']],
 diceYes:[[69,.08,0,'square'],[73,.08,.09,'square'],[81,.15,.18,'triangle']],
 diceNo:[[64,.08,0,'triangle'],[59,.14,.1,'triangle']],
 ko:[[55,.08,0,'triangle'],[48,.12,.09,'triangle'],[36,.18,.22,'triangle']],
 turn:[[74,.07,0,'triangle'],[76,.1,.08,'triangle']],
 victory:[[60,.12,0,'triangle'],[64,.12,.13,'triangle'],[69,.12,.26,'triangle'],[71,.12,.39,'triangle'],[76,.34,.52,'square']],
 defeat:[[64,.17,0,'triangle'],[59,.18,.18,'triangle'],[55,.26,.37,'triangle']],
 draw:[[60,.16,0,'triangle'],[62,.16,.18,'triangle'],[60,.2,.36,'triangle']],
 test:[[67,.1,0,'triangle'],[72,.16,.12,'triangle']]
};
const bass=[45,45,48,48,41,41,43,43,45,45,48,48,41,43,47,43];
const lead=[69,76,72,null,67,72,79,76,65,72,69,null,67,74,71,62];
// 16-step original loop. Notes are scheduled a fraction of a second ahead.
export const MUSIC_STEP=.24;
export function musicNotes(step){
 const i=((step%16)+16)%16,notes=[[bass[i],.19,0,'triangle',.42]];
 if(lead[i]!==null)notes.push([lead[i],.13,0,'square',.16]);
 if(i%2===0)notes.push([bass[i]+12,.07,.13,'triangle',.16]);
 return notes;
}
export function frequency(midi){return 440*2**((midi-69)/12)}
export function openingKey(roomId,uid){return 'fh-duel-intro:'+uid+':'+roomId}
export function shouldOpen(room,uid,storage){
 if(!uid||!room?.id||room.battle?.revision!==1||room.battle?.phase!=='action')return false;
 try{return storage?.getItem(openingKey(room.id,uid))!=='seen'}catch{return true}
}
export function resultCue(data){
 if(!data?.rated||!['win','loss','draw'].includes(data.result))return null;
 const {before_points:previous,points,delta,from_tier:from,to_tier:to}=data;
 if(![previous,points,delta].every(Number.isSafeInteger)||previous<0||points<0||points-previous!==delta||!from||!to)return null;
 return {previous,points,delta,from,to,kind:from===to?(delta>0?'gain':delta<0?'loss':'settled'):delta>0?'promotion':'demotion'};
}
