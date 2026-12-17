import QRCode from './qr-vendor/index.cjs';
import LEVEL from './qr-vendor/QRErrorCorrectLevel.cjs';
export const normalizeCode=v=>String(v??'').trim().toUpperCase().replace(/[\s-]/g,'');
export const validCode=v=>/^[A-F0-9]{12}$/.test(normalizeCode(v));
export function inviteHref(origin,code){if(!validCode(code))throw Error('房間代碼無效');const u=new URL('/',origin);u.searchParams.set('duel',normalizeCode(code));return u.href}
export function qrMatrix(url){
 const encoded=new URL(url).href;
 if(!/^[\x20-\x7e]+$/.test(encoded))throw Error('連結需轉為 ASCII');
 const qr=new QRCode(-1,LEVEL.M);qr.addData(encoded);qr.make();
 return qr.modules;
}
export function roomPhase(r,now=Date.now()){if(!r)return 'none';if(r.battle_phase==='finished')return 'finished';if(r.battle_phase==='draw')return 'draw';if(r.status==='closed')return 'closed';if(r.status==='started')return 'started';if(Date.parse(r.expires_at)<=now)return 'expired';if(r.status==='ready')return 'ready';if(r.player_b&&r.ban_enabled&&!(r.ban_ready_a&&r.ban_ready_b))return 'ban';return r.player_b?'lineups':'waiting'}
export function roomSide(room,uid){return uid&&room?.player_a===uid?'a':uid&&room?.player_b===uid?'b':null}
export const ROOM_LABELS={waiting:'等待對手',ban:'角色 BAN 選',lineups:'確認編隊',ready:'等待猜拳先攻',started:'對戰進行中',finished:'決鬥完賽',draw:'平局',closed:'已結束',expired:'房間已逾期',none:'未加入房間'};
