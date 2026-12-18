import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(name)=>readFileSync(new URL('../app/'+name,import.meta.url),'utf8');
const battle=read('duel-battle.jsx'),menu=read('duel-battle-menu.jsx'),css=read('duel-v2424.css');
test('橫向舞台使用分離的角色、血量與編隊格線，沒有重疊的絕對定位 HUD',()=>{
 assert.match(battle,/fh-landscape-shell fh2424-compact/);
 assert.match(css,/\.battle-fighter\s*\{[^}]*display:grid;grid-template-rows:auto minmax\(0,1fr\) auto/);
 assert.match(css,/\.battle-fighter \.battle-character\s*\{[^}]*display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
 assert.match(css,/\.battle-fighter \.battle-mini\s*\{\s*position:static;inset:auto;width:100%/);
 assert.match(css,/\.battle-fighter \.duel-portrait\s*\{\s*position:relative;inset:auto;width:100%;height:100%/);
 assert.match(css,/object-fit:contain;object-position:center/);
 assert.match(battle,/<div className="gba-hud"><h3[^>]*>[^<]+<\/h3><HP[^>]+\/><div className="fh2424-fighter-tags">/);
 assert.ok(read('layout.jsx').includes("import './duel-v2424.css'"));
});
test('工具列整合至回合列漢堡選單，保留原本功能與動畫切換',()=>{
 assert.doesNotMatch(battle,/className="fh-duel-top"/);
 assert.match(battle,/className="fh2424-topline".*?\{menu\}<\/div>/s);
 for(const action of ['fullscreen','openDrawer','media.enable','motion.toggle','onExit']) assert.ok(menu.includes('act('+action+')'),action);
 assert.match(menu,/aria-expanded=\{open\}/);
 assert.match(menu,/e.key==='Escape'/);
 assert.match(menu,/document.addEventListener\('pointerdown',outside\)/);
 assert.match(battle,/<MotionBar \{\.\.\.motion\} compact\/>/);
});
test('下方四招式格線與交換角色操作保留，不變更伺服器判定',()=>{
 assert.match(css,/\.battle-skills\s*\{\s*display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\);grid-template-rows:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.battle-skills \.fh242-skill-info\s*\{[^}]*overflow:auto/);
 assert.match(battle,/active.skills.map\(s=>/);
 assert.match(battle,/disabled=\{!attackAllowed\|\|!isSkillAvailable\(b,own,s.id,user.id\)\}/);
 assert.match(battle,/send\(replace\?'forced_swap':'swap'/);
});
