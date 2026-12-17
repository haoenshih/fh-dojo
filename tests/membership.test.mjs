import test from 'node:test';import assert from 'node:assert/strict';
import {membershipStatus,membershipDateInput,memberStats,hasPending,planPayload} from '../lib/membership.mjs';
const now=Date.parse('2027-01-01T00:00:00Z');
test('無效、免費及到期狀態不顯示有效付費',()=>{assert.equal(membershipStatus(null,now).key,'free');assert.equal(membershipStatus('invalid',now).key,'expired');assert.equal(membershipStatus(new Date(now).toISOString(),now).key,'expired');assert.equal(membershipStatus(new Date(now+1).toISOString(),now).key,'premium')});
test('剩餘天數與台灣到期日期',()=>{assert.equal(membershipStatus('2027-01-02T00:00:01Z',now).days,2);assert.equal(membershipDateInput('2027-01-01T17:00:00Z'),'2027-01-02')});
test('會員統計依有效期限而非會員紀錄存在',()=>assert.deepEqual(memberStats([{id:1},{id:2},{id:3}],[{player_id:2,premium_until:'2026-12-31T00:00:00Z'},{player_id:3,premium_until:'2027-01-02T00:00:00Z'}],now),{free:1,expired:1,premium:1}));
test('待審核阻止重複申請；價格及期間須有效',()=>{assert.equal(hasPending([{status:'pending'}]),true);assert.equal(hasPending([{status:'cancelled'}]),false);assert.throws(()=>planPayload({name:'A',days:'0',price_ntd:'1'}));assert.throws(()=>planPayload({name:'A',days:30,price_ntd:'0'}));assert.equal(planPayload({name:' A ',days:'30',price_ntd:'99',active:'on'}).name,'A')});
