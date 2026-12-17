import webpush from 'web-push';
import {randomBytes} from 'node:crypto';
const {publicKey,privateKey}=webpush.generateVAPIDKeys();
console.log('只需產生一次。請將以下設定直接貼到 Vercel，勿貼至聊天室或 GitHub。');
console.log('NEXT_PUBLIC_FH_VAPID_PUBLIC_KEY='+publicKey);
console.log('FH_VAPID_PRIVATE_KEY='+privateKey);
console.log('FH_PUSH_WEBHOOK_SECRET='+randomBytes(32).toString('hex'));
console.log('FH_VAPID_SUBJECT=https://fh-dojo-axgj.vercel.app');
