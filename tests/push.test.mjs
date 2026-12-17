import test from 'node:test';
import assert from 'node:assert/strict';
import {validPushEndpoint,pushHref,keyBytes} from '../lib/push.mjs';
import {authorized,webhookJob,runPushJob} from '../lib/push-server.mjs';
const id='f59bfe30-1234-4567-8989-0123456789ab';
test('push endpoints allow known providers and reject arbitrary hosts, credentials and path tricks',()=>{
 for(const url of ['https://fcm.googleapis.com/fcm/send/test','https://web.push.apple.com/a','https://updates.push.services.mozilla.com/wpush/v2/a'])assert.ok(validPushEndpoint(url));
 for(const url of ['http://fcm.googleapis.com/a','https://fcm.googleapis.com.evil.test/a','https://fcm.googleapis.com@evil.test/a','https://evil.test/a','https://fcm.googleapis.com:443/a','https://fcm.googleapis.com/\\evil.test','https://fcm.googleapis.com/a#b'])assert.equal(validPushEndpoint(url),false);
 assert.equal(pushHref('https://bad.test'),'/player?view=notifications');assert.equal(pushHref(id),'/player?view=live&event='+id);assert.deepEqual([...keyBytes('AQID')],[1,2,3])
});
test('webhook only accepts authorized insert job identifiers',()=>{
 const secret='a'.repeat(64);assert.ok(authorized('Bearer '+secret,secret));assert.equal(authorized('Bearer '+secret+'x',secret),false);assert.equal(authorized('Bearer '+secret,undefined),false);assert.equal(authorized('Bearer bad','bad'),false);
 assert.equal(webhookJob({type:'INSERT',schema:'public',table:'fh_push_jobs',record:{id}}),id);assert.equal(webhookJob({type:'UPDATE',schema:'public',table:'fh_push_jobs',record:{id}}),null);assert.equal(webhookJob({type:'INSERT',schema:'public',table:'profiles',record:{id}}),null)
});
test('claim database payload, delivery counts, stale device removal, repeat without sending',async()=>{
 const device={id,endpoint:'https://fcm.googleapis.com/fcm/send/a',p256dh:'A'.repeat(87),auth:'B'.repeat(22)},calls=[];let claimed=false,deliveries=0;
 const db={rpc:async(name,args)=>{calls.push([name,args]);if(name==='fh_push_claim'){if(claimed)return {data:null};claimed=true;return {data:{id,kind:'call',title:'現場叫號',body:'第1號台',event_id:id,devices:[device,{...device,endpoint:'https://fcm.googleapis.com/fcm/send/b'},{...device,endpoint:'https://bad.test/a'}]}}}return {data:null}}};
 const result=await runPushJob(db,id,async(s,p,o)=>{deliveries++;assert.equal(JSON.parse(p).title,'現場叫號');assert.equal(o.TTL,120);if(s.endpoint.endsWith('/b'))throw {statusCode:410}});
 assert.deepEqual(result,{sent:1,failed:2});assert.equal(deliveries,2);assert.deepEqual(calls[1][1].p_expired,[id]);assert.deepEqual(await runPushJob(db,id,()=>assert.fail()),{skipped:true})
});
