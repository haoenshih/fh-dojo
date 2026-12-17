import QRCode from './qr-vendor/index.cjs';
import LEVEL from './qr-vendor/QRErrorCorrectLevel.cjs';
import {tierInfo} from './duel-ratings.mjs';
import {division} from './competition-v226.mjs';
export const normalizeCard=v=>String(v??'').trim().toUpperCase().replace(/^FH33:/,'').replace(/[\s-]/g,'');
export const validCard=v=>/^[A-F0-9]{32}$/.test(normalizeCard(v));
export const playerNumber=n=>/^[1-9][0-9]*$/.test(String(n))?'FH-'+String(n).padStart(6,'0'):'—';
export const formatCard=v=>validCard(v)?normalizeCard(v).match(/.{8}/g).join('-'):'—';
export function cardMatrix(v){if(!validCard(v))throw Error('選手證代碼無效');const qr=new QRCode(-1,LEVEL.M);qr.addData('FH33:'+normalizeCard(v));qr.make();return qr.modules}
export const sportRatings=(card)=>['戰鬥陀螺','PLAKORO寶可骰'].map(sport=>{const season=card.seasons?.[sport],rating=card.ratings?.[sport]?.rating;return {sport,points:season?.points??rating?.points??null,rank:season?.rank??rating?.rank??null,tier:season&&Array.isArray(season.tiers)&&season.tiers.length===8?division(season.points,season.tiers).label:rating?.tier?tierInfo(rating.tier).label:null,season:season?.name||null}});
