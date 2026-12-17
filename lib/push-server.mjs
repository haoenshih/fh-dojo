import {timingSafeEqual} from 'node:crypto';
import {validId,validPushEndpoint,pushHref} from './push.mjs';
export function authorized(header,secret){
 if(typeof secret!=='string'||secret.length<32||typeof header!=='string')return false;
 const a=Buffer.from(header),b=Buffer.from('Bearer '+secret);return a.length===b.length&&timingSafeEqual(a,b)
}
export function webhookJob(body){return body?.type==='INSERT'&&body?.schema==='public'&&body?.table==='fh_push_jobs'&&validId(body?.record?.id)?body.record.id:null}
export async function runPushJob(db,id,send){
 const {data:job,error}=await db.rpc('fh_push_claim',{p_job:id});if(error)throw Error('claim failed');if(!job)return {skipped:true};
 let sent=0,failed=0;const expired=[];
 const payload=JSON.stringify({id:job.id,kind:job.kind,title:String(job.title||'FH通知').slice(0,80),body:String(job.body||'').slice(0,220),url:pushHref(job.event_id)});
 const devices=Array.isArray(job.devices)?job.devices.slice(0,5):[];
 await Promise.all(devices.map(async d=>{
  if(!validPushEndpoint(d.endpoint)||!validId(d.id)||!(/^[A-Za-z0-9_-]{87}$/).test(d.p256dh)||!(/^[A-Za-z0-9_-]{22}$/).test(d.auth)){failed++;return}
  try{await send({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth}},payload,{TTL:job.kind==='call'?120:300,urgency:job.kind==='call'?'high':'normal',timeout:5000});sent++}
  catch(e){failed++;if([404,410].includes(e?.statusCode))expired.push(d.id)}
 }));
 const result=await db.rpc('fh_push_finish',{p_job:id,p_sent:sent,p_failed:failed,p_expired:expired});if(result.error)throw Error('finish failed');
 return {sent,failed}
}
