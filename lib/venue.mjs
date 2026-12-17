import QRCode from './qr-vendor/index.cjs';
import LEVEL from './qr-vendor/QRErrorCorrectLevel.cjs';
export const normalizeCheckin=v=>String(v??'').trim().toUpperCase().replace(/^FH30:/,'').replace(/[\s-]/g,'');
export const validCheckin=v=>/^[0-9A-F]{12}$/.test(normalizeCheckin(v));
export function checkinMatrix(code){if(!validCheckin(code))throw Error('報到代碼無效');const qr=new QRCode(-1,LEVEL.M);qr.addData('FH30:'+normalizeCheckin(code));qr.make();return qr.modules}
export const bibLabel=n=>Number.isInteger(n)&&n>0?'#'+String(n).padStart(3,'0'):'—';
export function stationState(station,calls=[]){
 const c=station.current&&calls.find(c=>c.station===station.station&&[c.match_id,c.heat_id].includes(station.current.id));
 return {call:c||null,state:!station.current?'idle':c?.state||'ready',label:!station.current?'空閒':c?.state==='called'?'叫號中':c?.state==='playing'?'使用中':'待叫號'};
}
export function rowPlayers(row,multi,heatEntries){return row?(multi?heatEntries.filter(e=>e.heat_id===row.id).map(e=>e.player_id):[row.a,row.b].filter(Boolean)):[]}
export function playerQueue(event,rows,heatEntries,playerId,calls=[]){
 const multi=event?.participant_mode==='multi';const pool=rows.filter(m=>m.status==='pending').slice().sort((a,b)=>a.round-b.round||a.position-b.position);
 return pool.filter(r=>rowPlayers(r,multi,heatEntries).includes(playerId)).map(r=>{const same=pool.filter(x=>x.station===r.station),ahead=same.findIndex(x=>x.id===r.id);return {row:r,ahead,...(ahead===0?stationState({station:r.station,current:r},calls):{state:'queued',label:'候賽中',call:null})}});
}
