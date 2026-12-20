import test from 'node:test';import assert from 'node:assert/strict';
import {teamLevel,teamTier,validLineup} from '../lib/team-league.mjs';
test('V2.69 戰隊養成門檻、最高等級與段位',()=>{assert.equal(teamLevel(0).level,1);assert.equal(teamLevel(799).level,4);assert.equal(teamLevel(800).level,5);assert.equal(teamLevel(50*49**2).level,50);assert.equal(teamTier(-10),'青銅');assert.equal(teamTier(5000),'神話')});
test('V2.69 排陣人數及不重複',()=>{assert.ok(validLineup(['a','b','c'],3));assert.ok(!validLineup(['a','a','c'],3));assert.ok(!validLineup(['a','','c'],3));assert.ok(!validLineup(['a','b'],3))});
