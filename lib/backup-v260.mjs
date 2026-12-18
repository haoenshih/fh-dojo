// Optional local-only app-schema dump. No password in CLI arguments or file.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const target=process.argv[2];
try{
 if(!target||!process.env.PGHOST||!process.env.PGUSER||!process.env.PGDATABASE)throw Error('請在本機設定 PGHOST、PGUSER、PGDATABASE、PGPORT、PGSSLMODE=require，並指定專案外的備份資料夾。密碼由 PostgreSQL 安全提示或本機密碼檔輸入。');
 fs.mkdirSync(target,{recursive:true});const dir=fs.realpathSync(target),root=fs.realpathSync(project),rel=path.relative(root,dir);
 if(rel===''||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('備份必須位於 Git 專案外。');
 const file=path.join(dir,'FH-public-'+new Date().toISOString().replace(/[:.]/g,'-')+'.dump'),check=file+'.sha256';
 if(fs.existsSync(file)||fs.existsSync(check))throw Error('備份檔已存在');
 const exe=process.platform==='win32'?'pg_dump.exe':'pg_dump',restore=process.platform==='win32'?'pg_restore.exe':'pg_restore';
 const dump=spawnSync(exe,['--format=custom','--schema=public','--no-owner','--no-privileges','--file',file],{stdio:'inherit',shell:false});
 if(dump.error||dump.status!==0){if(fs.existsSync(file))fs.renameSync(file,file+'.incomplete');throw Error('pg_dump 未成功，請檢查 PostgreSQL 客戶端及連線。')}
 const verified=spawnSync(restore,['--list',file],{stdio:'ignore',shell:false});
 if(verified.error||verified.status!==0){fs.renameSync(file,file+'.unverified');throw Error('備份目錄驗證未通過。')}
 const sha=createHash('sha256');for await(const chunk of fs.createReadStream(file))sha.update(chunk);fs.writeFileSync(check,sha.digest('hex')+'  '+path.basename(file)+'\n',{flag:'wx'});
 console.log('已產生並驗證備份目錄：'+file+'\n僅 public schema，未備份 Auth、Storage 物件、角色權限或 Supabase 設定。請另外保管並在測試資料庫驗證還原。');
}catch(e){console.error(e.message);process.exitCode=1}
