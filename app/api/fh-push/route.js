import {createClient} from '@supabase/supabase-js';
import webpush from 'web-push';
import {authorized,webhookJob,runPushJob} from '../../../lib/push-server.mjs';
export const runtime='nodejs';
export const maxDuration=30;
function config(){return {url:process.env.NEXT_PUBLIC_SUPABASE_URL,secretKey:process.env.SUPABASE_SECRET_KEY,secret:process.env.FH_PUSH_WEBHOOK_SECRET,publicKey:process.env.NEXT_PUBLIC_FH_VAPID_PUBLIC_KEY,privateKey:process.env.FH_VAPID_PRIVATE_KEY,subject:process.env.FH_VAPID_SUBJECT}}
export async function POST(req){
 const c=config();if(!authorized(req.headers.get('authorization'),c.secret))return Response.json({error:'Unauthorized'},{status:401});
 if(!c.url||!c.secretKey||!c.publicKey||!c.privateKey||!c.subject)return Response.json({error:'Not configured'},{status:503});
 let id;try{const raw=await req.text();if(raw.length>4096)throw Error('size');id=webhookJob(JSON.parse(raw))}catch{}
 if(!id)return Response.json({error:'Invalid job'},{status:400});
 try{
  const db=createClient(c.url,c.secretKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(6500)})}});
  const result=await runPushJob(db,id,(subscription,payload,options)=>webpush.sendNotification(subscription,payload,{...options,vapidDetails:{subject:c.subject,publicKey:c.publicKey,privateKey:c.privateKey}}));
  return Response.json(result);
 }catch{return Response.json({error:'Delivery failed'},{status:502})}
}
