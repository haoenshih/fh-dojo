import test from 'node:test';
import assert from 'node:assert/strict';
import {sniffImage,validateImage,resizeDimensions,checkProfileSaved,uploadDojoArt} from '../lib/dojo-art.mjs';
const jpeg=new Uint8Array([255,216,255,224,1,2,3]);
test('圖片按實際檔頭辨識，不受電腦瀏覽器提供的 MIME 影響',async()=>{
 assert.deepEqual(await validateImage(new Blob([jpeg],{type:''})),{type:'image/jpeg',ext:'jpg'});
 assert.equal(sniffImage(Uint8Array.from([137,80,78,71,13,10,26,10])).ext,'png');
 assert.equal(sniffImage(Buffer.from('RIFF0000WEBP')).ext,'webp');
 await assert.rejects(validateImage(new Blob(['not an image'],{type:'image/jpeg'})));
 await assert.rejects(validateImage(new Blob([])));
 assert.deepEqual(resizeDimensions(4000,2000,2048),[2048,1024]);
 assert.deepEqual(resizeDimensions(200,100,1024),[200,100]);
});
test('上傳使用真實 MIME、唯一檔名並確認公開圖片可讀',async()=>{
 let saved,verified;const bucket={upload:async(...args)=>{saved=args;return {error:null}},getPublicUrl:p=>({data:{publicUrl:'https://example.test/'+p}})};
 const db={storage:{from:n=>{assert.equal(n,'fh-dojo-art');return bucket}}};
 const blob=new Blob([jpeg],{type:'image/jpeg'});
 const folder='00000000-0000-4000-8000-000000000002';
 const deps={prepare:async()=>({blob,type:'image/jpeg',ext:'jpg'}),uuid:()=> '00000000-0000-4000-8000-000000000010',verify:async(u)=>{verified=u}};
 const path=await uploadDojoArt(db,blob,folder,'cover',deps);
 assert.equal(path,folder+'/00000000-0000-4000-8000-000000000010.jpg');assert.equal(saved[2].contentType,'image/jpeg');assert.equal(saved[2].upsert,false);assert.equal(verified,'https://example.test/'+path);
 await assert.rejects(uploadDojoArt(db,blob,folder,'cover',{...deps,verify:async()=>{throw Error('公開圖片讀取失敗')}}),/公開圖片/);
});
test('道館圖片 read-back 不會把未改變的舊路徑判定為儲存成功',()=>{
 const e={id:'store',description:'hello',logo:'new',cover:null};
 assert.throws(()=>checkProfileSaved({id:'store',description:'hello',logo_path:'old',cover_path:null},e),/尚未確認/);
 assert.equal(checkProfileSaved({id:'store',description:'hello',logo_path:'new',cover_path:null},e).id,'store');
});
