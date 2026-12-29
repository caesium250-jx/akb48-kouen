'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArticle, blogChanges, updateCast, reconcile, excluded } = require('../scripts/cast');
const { parseEvent, build, readSnapshot, serialize } = require('../scripts/build-data');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('归一化活动名称，排除粉丝活动但保留正式的周年和元日公演', () => {
    assert.ok(excluded('「柱の会限定 AKB48劇場開催 ファンイベント」'));
    assert.ok(excluded(' 春 ﾌｧﾝｲﾍﾞﾝﾄ 2027'));
    assert.ok(excluded('「２０周年　記念イベント！」', ['20周年記念イベント!']));
    assert.ok(!excluded('AKB48劇場21周年特別記念公演'));
    assert.ok(!excluded('AKB48劇場 2027年元日公演'));
});

test('同日两场分别替演，晚场的第二次换人不能影响午场，重复校正不改变结果', () => {
    const members = { 1:'正鋳真優', 2:'髙橋舞桜', 3:'倉野尾成美', 4:'川村結衣' };
    const shows = ['13:00','17:30','19:00'].map(time => ({ title:'「ここからだ」公演', time, members:'1,2' }));
    shows.push({ title:'「ＲＥＳＥＴ」公演', time:'17:30', members:'1,2' });
    const data = { members, meta: {}, schedule: { '2026_11_3': shows } };
    reconcile(data, {});
    assert.deepEqual(shows.map(s => s.members), ['1,4', '4,3', '1,2', '1,2']);
    const once = serialize(data);
    assert.equal(serialize(reconcile(data, {})), once);
});

test('日历正文识别休演、替演，部分出演仍计入，未匹配的成员不替换', () => {
    const parse = body => parseEvent({ title:'公演', member:'1,2', body }, {甲:'1',乙:'2',丙:'3'}).members;
    assert.equal(parse('※甲は休演となります。'), '2');
    assert.equal(parse('※甲が休演、代わりに丙が出演。'), '2,3');
    assert.equal(parse('※甲が休演となり、代わりに未知が出演いたします。'), '1,2');
    assert.equal(parse('※甲は一部出演となります。'), '1,2');
});

test('博客多日期、多场、多人替演按日本开演时间拆分，跨年与一部出演分开处理', () => {
    const body = '<p>▼2026年12月31日（木）</p>「ＲＥＳＥＴ」公演 13:00／17:30開演<br>' +
        '【休演】甲・乙<br>【出演】丙・丁<br>1/1(金)「ここからだ」18:30公演<br>乙 ⇒ 丙';
    const rules = parseArticle(body, '202612', '1');
    assert.deepEqual(rules.map(r => [r.date,r.time,r.remove,r.add]), [
        ['2026_12_31','13:00','甲・乙','丙・丁'], ['2026_12_31','17:30','甲・乙','丙・丁'],
        ['2027_1_1','18:30','乙','丙']
    ]);
    const part = parseArticle('本日（2026年11月12日(木)）「公演名」18:30公演に出演予定でした甲ですが、体調不良のため一部出演となります。', '202611', '2');
    assert.equal(part[0].partial, '甲');
    assert.deepEqual(parseArticle('1/1(金)「ここからだ」公演 【休演】甲 【出演】乙', '202612', '3'), []);
});

test('每月博客翻页、去重，只抓取官方变更，日历重新覆盖或博客暂时失败时仍保留变更', async () => {
    const base = 'https://ameblo.jp/akihabara48/';
    const urls = [];
    const mock = async url => {
        urls.push(url);
        if (url === base + 'archive-202701.html') return '<a href="/akihabara48/entry-1.html">一般告知</a>' +
            '<a href="/akihabara48/archive2-202701.html">2</a>';
        if (url === base + 'archive2-202701.html') return '<a href="https://ameblo.jp/akihabara48/entry-2.html"><span>【本日の劇場公演】出演メンバー変更</span></a>'.repeat(2);
        if (url === base + 'entry-2.html') return '1/2(土)「RESET」公演 17:30開演<br>【休演】甲<br>【出演】乙';
        throw Error(url);
    };
    const rules = await blogChanges('202701', mock);
    assert.equal(urls.length, 3);
    assert.equal(rules.length, 1);
    const fresh = () => ({ members: { 1:'甲', 2:'乙' }, meta:{updated:'2027-01-03', updatedTime:'12:00'},
        schedule:{ '2027_1_2': [{title:'「ＲＥＳＥＴ」公演',time:'17:30',members:'1'}] } });
    const previous = await updateCast(fresh(), fresh(), {}, async m => m === '202701' ? rules : []);
    const next = await updateCast(fresh(), previous, {}, async () => { throw Error('timeout'); });
    assert.equal(next.schedule['2027_1_2'][0].members, '2');
    assert.deepEqual(next.meta.castChanges, rules);
});

test('全量和每日增量同步都重新应用正确阵容，且保留被撤销的日期为空', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-test-'));
    const file = path.join(dir, 'data.js');
    t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
    const request = async (key, {year,month} = {}) => {
        if (key === 'member/list') return {result:'ok',data:{1:{name:'正鋳真優'},2:{name:'岩立沙穂'}}};
        const thismonth = year === 2026 && month === 11 ? {
            '2026_11_11': [{parent_category:1,title:'「ＲＥＳＥＴ」公演',body:'19:00開演',member:'1'}],
            '2026_11_15': [{parent_category:1,title:'柱の会 ファンイベント',member:'2'}]
        } : {};
        return {result:'ok',data:{thismonth}};
    };
    for (const recent of [false,true]) {
        await build({file,request,now:new Date('2026-11-29'),recent,scan:async () => []});
        const {schedule} = readSnapshot(file);
        assert.equal(schedule['2026_11_11'][0].members, '2');
        assert.equal(schedule['2026_11_15'], undefined);
        assert.equal(schedule['2026_11_3'], undefined);
    }
});
