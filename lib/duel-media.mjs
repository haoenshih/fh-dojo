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
 if(Object.values(cue.sides||{}).some(s=>s.baseImmune))sounds.push({name:'guard',at:.24});
 if(typeof cue.dice==='boolean')sounds.push({name:cue.dice?'diceYes':'diceNo',at:.43});
 if(Object.values(cue.sides||{}).some(s=>s.changes?.some(c=>c.ko)))sounds.push({name:'ko',at:.80});
 if(cue.turn)sounds.push({name:'turn',at:1.06});
 if(cue.result)sounds.push({name:cue.result,at:1.24});
 return {sounds,vibration:cue.result==='victory'?[45,50,45]:cue.kind==='hit'?[35]:cue.kind==='miss'?[15]:[18,35,18]};
}
// Each tuple contains MIDI note, duration seconds, offset seconds and oscillator type.
// These melodies and tones are bespoke, not taken from existing games.
export const SOUND_NOTES={
 intro:[[55,.12,0,'triangle'],[62,.12,.13,'triangle'],[67,.25,.27,'square'],[74,.24,.52,'triangle']],
 hit:[[68,.075,0,'square'],[76,.07,.075,'square'],[81,.07,.145,'triangle'],[43,.10,.23,'sawtooth'],[35,.16,.29,'triangle'],[56,.065,.34,'square']],
 guard:[[72,.09,0,'triangle'],[79,.1,.08,'square'],[84,.15,.16,'triangle']],
 miss:[[72,.055,0,'square'],[66,.075,.07,'square'],[55,.13,.18,'triangle']],
 swap:[[50,.08,0,'triangle'],[57,.08,.09,'triangle'],[62,.12,.18,'triangle']],
 diceYes:[[69,.08,0,'square'],[73,.08,.09,'square'],[81,.15,.18,'triangle']],
 diceNo:[[64,.08,0,'triangle'],[59,.14,.1,'triangle']],
 ko:[[55,.08,0,'triangle'],[48,.12,.09,'triangle'],[36,.18,.22,'triangle']],
 turn:[[67,.055,0,'square'],[74,.055,.065,'square'],[79,.12,.135,'triangle']],
 victory:[[60,.12,0,'triangle'],[64,.12,.13,'triangle'],[69,.12,.26,'triangle'],[71,.12,.39,'triangle'],[76,.34,.52,'square']],
 defeat:[[64,.17,0,'triangle'],[59,.18,.18,'triangle'],[55,.26,.37,'triangle']],
 draw:[[60,.16,0,'triangle'],[62,.16,.18,'triangle'],[60,.2,.36,'triangle']],
 test:[[67,.1,0,'triangle'],[72,.16,.12,'triangle']]
};
// Original four-phrase chip score with a square lead, arpeggiated triangle chord
// and short bass/percussion pulses. No sampled or copied game music.
const bass=[45,45,45,45,53,53,53,53,48,48,48,48,55,55,55,55,45,45,45,45,50,50,50,50,53,53,53,53,52,52,52,52,
 45,45,45,45,53,53,53,53,48,48,48,48,55,55,55,55,50,50,50,50,53,53,53,53,52,52,52,52,45,45,45,45];
const lead=[69,null,76,72,77,76,74,null,72,67,72,79,74,null,71,67,69,72,76,81,77,null,74,69,72,77,81,77,76,74,71,null,
 81,76,72,76,77,81,84,null,79,76,72,67,74,79,83,79,81,77,74,69,77,72,69,65,76,71,68,71,69,76,81,null];
export const MUSIC_STEP=.155;
export const MUSIC_LENGTH=lead.length;
export function musicNotes(step){
 const i=((step%MUSIC_LENGTH)+MUSIC_LENGTH)%MUSIC_LENGTH,root=bass[i],chord=[0,i>=56&&i<60?4:3,7,12];
 const notes=[[root+(i%4===2?12:0),.12,0,'triangle',.32],[root+24+chord[i%4],.065,.055,'triangle',.10]];
 if(lead[i]!==null)notes.push([lead[i],.10,0,'square',.13]);
 if(i%4===0)notes.push([31,.038,0,'triangle',.21]);
 if(i%4===2)notes.push([51,.026,.015,'sawtooth',.07]);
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
