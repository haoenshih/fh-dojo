export const MAX_ART_BYTES=5*1024*1024;
export function sniffImage(bytes){
 const b=new Uint8Array(bytes);
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return {type:'image/png',ext:'png'};
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return {type:'image/jpeg',ext:'jpg'};
 if(b.length>=12&&String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP')return {type:'image/webp',ext:'webp'};
 return null
}
export async function validateImage(file){
 if(!file||!file.size)throw Error('請選擇非空白圖片');
 const type=sniffImage(await file.slice(0,16).arrayBuffer());
 if(!type)throw Error('圖片須為真正的 PNG、JPG 或 WebP；HEIC 請先轉成 JPG');
 return type
}
export function resizeDimensions(w,h,max){
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)throw Error('無法讀取圖片尺寸');
 if(w*h>100000000)throw Error('圖片像素太大，請先縮小再上傳');
 const scale=Math.min(1,max/Math.max(w,h));
 return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))]
}
export async function prepareImage(file,kind='cover'){
 const meta=await validateImage(file);
 if(file.size>32*1024*1024)throw Error('原始圖片超過 32 MB，請先縮小');
 const url=URL.createObjectURL(file.slice(0,file.size,meta.type));
 let image;
 try{
  image=await new Promise((resolve,reject)=>{const i=new Image();const timer=setTimeout(()=>{i.src='';reject(Error('圖片讀取逾時'))},12000);i.onload=()=>{clearTimeout(timer);resolve(i)};i.onerror=()=>{clearTimeout(timer);reject(Error('無法解碼圖片，請重新匯出為 JPG 或 PNG'))};i.src=url});
  const [w,h]=resizeDimensions(image.naturalWidth,image.naturalHeight,kind==='cover'?2048:1024);
  if(w===image.naturalWidth&&h===image.naturalHeight&&file.size<=MAX_ART_BYTES)return {blob:file.slice(0,file.size,meta.type),...meta};
  const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');if(!ctx)throw Error('此裝置無法縮小圖片，請先縮成 5 MB 以下');
  ctx.drawImage(image,0,0,w,h);
  for(const quality of [.9,.76,.55]){
   const blob=await new Promise(resolve=>c.toBlob(resolve,'image/webp',quality));
   if(blob&&blob.size<=MAX_ART_BYTES){const info=await validateImage(blob);return {blob,...info}}
  }
  // PNG preserves transparent logos on browsers that cannot encode WebP.
  const png=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
  if(png&&png.size<=MAX_ART_BYTES)return {blob:png,type:'image/png',ext:'png'};
  throw Error('圖片縮小後仍超過 5 MB，請先降低解析度');
 }finally{URL.revokeObjectURL(url)}
}
export function imageUrl(db,path){return path&&db?db.storage.from('fh-dojo-art').getPublicUrl(path).data.publicUrl:''}
export function publicImageReady(url,timeout=15000){
 return new Promise((resolve,reject)=>{const img=new Image(),timer=setTimeout(()=>{img.src='';reject(Error('公開圖片讀取逾時，原本的圖片未被取代'))},timeout);
  img.onload=()=>{clearTimeout(timer);resolve()};img.onerror=()=>{clearTimeout(timer);reject(Error('公開圖片讀取失敗，請確認資料庫更新及 Storage 設定；原本的圖片未被取代'))};img.src=url})
}
export async function uploadDojoArt(db,file,folder,kind='cover',{prepare=prepareImage,verify=publicImageReady,uuid=()=>crypto.randomUUID()}={}){
 const {blob,type,ext}=await prepare(file,kind);const path=folder+'/'+uuid()+'.'+ext;
 const {error}=await db.storage.from('fh-dojo-art').upload(path,blob,{contentType:type,cacheControl:'3600',upsert:false});
 if(error)throw Error('圖片上傳失敗：'+error.message);
 await verify(imageUrl(db,path));
 return path
}
export function checkProfileSaved(saved,expected){
 if(!saved||saved.id!==expected.id||(saved.description??'')!==expected.description||(saved.logo_path??null)!==expected.logo||(saved.cover_path??null)!==expected.cover)throw Error('儲存已送出，但尚未確認資料已更新。請按重新整理確認，勿重複上傳。');
 return saved
}
