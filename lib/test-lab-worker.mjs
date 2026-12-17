import {PGlite} from './index.js';
import {TestLab} from './test-lab-engine.mjs';
let lab;
const allowed=new Set(['createTournament','tournament','checkin','publishDraw','venueAction','forfeit','issueCheckin','redeemCheckin','noticeInbox','reviewCardDemo','start','advance','score','heatScore','ticket','auto','createDuel','duel','act','autoDuel']);
let chain=Promise.resolve();
self.onmessage=({data:{id,method,args=[]}})=>{chain=chain.then(async()=>{try{
 if(method==='init'){const db=new PGlite();try{const response=await fetch(new URL('./schema.txt',import.meta.url));if(!response.ok)throw Error('無法載入測試資料庫規則');lab=new TestLab(db);await lab.init(await response.text());self.postMessage({id,value:true})}catch(e){await db.close().catch(()=>{});lab=null;throw e}return}
 if(!lab||!allowed.has(method))throw Error('測試引擎未初始化或操作不支援');const value=await lab[method](...args);self.postMessage({id,value});
 }catch(e){self.postMessage({id,error:e.message||String(e)})}})};
