import {test} from 'node:test';import assert from 'node:assert/strict';
import {noticeLabel,badgeCount,noticeTime,noticeEventHref} from '../lib/notifications.mjs';
test('公告標籤、通知未讀數與安全賽事連結',()=>{assert.equal(noticeLabel({kind:'announcement',scope:'dojo'}),'道館成員公告');assert.equal(noticeLabel({kind:'call'}),'現場叫號');assert.equal(badgeCount(100),'99+');assert.equal(badgeCount(0),'0');assert.equal(new URL(noticeEventHref('x&evil=1'),'https://example.com').searchParams.get('event'),'x&evil=1');assert.equal(noticeTime('bad'),'')});
