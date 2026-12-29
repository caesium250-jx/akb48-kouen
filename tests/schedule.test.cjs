const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { parseEvent, build, monthsToFetch, fetchSchedule, serialize, readSnapshot } = require('../scripts/build-data.js');
const get = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const vue = {};
vm.createContext(vue);
vm.runInContext(get('js/vendor/vue.global.prod.js'), vue);

const event = (time, members = '1,2') => ({ title: '公演', time, members });
const snapshot = () => ({
    members: { 1: '甲', 2: '乙', 3: '丙' },
    schedule: {
        '2026_1_1': [event('13:00'), event('18:30', '2')],
        '2026_10_1': [event('19:00')], '2026_11_1': [event('19:00')],
        '2026_12_31': [event('19:00')], '2027_1_1': [event('17:00', '3')]
    },
    meta: { from: '2026-01', through: '2027-02' }
});
function frontend(data = snapshot()) {
    return vm.runInNewContext(serialize(data) + '\n' + get('js/search.js') + '\n' + get('js/composables.js') + '\n' +
        'const today=ref("2027-01-02"), store=useDataStore(), cal=useCalendar(store,today), filter=useFilter(store,cal,today);' +
        '({store,cal,filter,today,calendarGrid,loadSchedule,toEvent,weekday,useWatchPlan,quick:useMemberPicker(computed(()=>store.membersForYear(cal.year.value)),filter.selectedMembers)})', { Vue: vue.Vue, window: {} });
}

test('月份严格隔离，年份切换时按选中年统计，今天不计入', () => {
    const { store, cal } = frontend();
    assert.equal(cal.allEvents.value.length, 1);
    cal.shiftMonth(-12);
    assert.equal(cal.period.value, '2026-01');
    assert.equal(cal.allEvents.value.length, 2);
    assert.equal(store.counts(2026, '2026-01-01')['乙'], undefined);
    assert.equal(store.counts(2026, '2027-01-02')['乙'], 5);
    assert.equal(store.counts(2027, '2027-01-02')['丙'], 1);
    cal.selectDate('2025-12-31');
    assert.equal(cal.period.value, '2025-12');
});

test('2026 年已核实的换人、部分出演及粉丝活动在前端统计和成员筛选中一致', () => {
    const { store, filter, cal } = frontend(readSnapshot(path.join(__dirname, '../js/data.js')));
    const counts = store.counts(2026, '2026-12-29');
    assert.equal(counts['正鋳真優'], 122);
    assert.equal(counts['平田侑希'], 106);
    cal.period.value = '2026-11';
    assert.ok(!cal.allEvents.value.some(e => e.date === '2026-11-15'));
    filter.toggleMember('正鋳真優');
    assert.equal(filter.filtered.value.length, 14);
    assert.deepEqual([...filter.filtered.value.filter(e => e.date === '2026-11-03').map(e => e.time)], ['12:00']);
    assert.ok(!filter.filtered.value.some(e => e.date === '2026-11-11'));
    assert.ok(filter.filtered.value.some(e => e.date === '2026-11-12'));
});

test('闰年、跨月补位和北京时间零点', () => {
    const { calendarGrid, toEvent, weekday } = frontend();
    for (let year = 2025; year < 2035; year++) for (let month = 1; month <= 12; month++) {
        const days = calendarGrid(year, month, '', new Map());
        assert.equal(days.length % 7, 0);
        assert.equal(weekday(days[0].date), '星期日');
        assert.equal(weekday(days.at(-1).date), '星期六');
        assert.equal(days.filter(d => d.inMonth).length, new Date(Date.UTC(year, month, 0)).getUTCDate());
    }
    const ev = toEvent('2027_1_1', event('00:25'), 0, {});
    assert.equal(ev.date, '2026-12-31');
    assert.equal(ev.time, '23:25');
});

test('成员交集、圆点、日期和今日起条件联动', () => {
    const { cal, filter, today } = frontend();
    cal.shiftMonth(-12);
    filter.toggleMember('乙');
    filter.toggleMember('甲');
    assert.equal(filter.filtered.value.length, 1);
    assert.equal(filter.calendarDays.value.find(d => d.date === '2026-01-01').count, 1);
    cal.selectDate('2026-01-02');
    assert.equal(filter.filtered.value.length, 0);
    today.value = '2026-01-01';
    filter.setMode('future');
    assert.equal(filter.filtered.value.length, 1);
    today.value = '2026-01-02';
    assert.equal(filter.filtered.value.length, 0);
});

test('缓存按完整月份淘汰撤销的公演，保留覆盖范围外记录', () => {
    const { loadSchedule } = frontend();
    const data = snapshot();
    const cache = { '2025_12_1': [event('11:00')], '2026_1_4': [event('13:00')], '2026_2_2': [event('18:00')] };
    cache['2025_12_1'][0].obsoleteLink = 'old';
    let saved;
    const merged = loadSchedule(data.schedule, data.meta, {
        getItem: () => JSON.stringify(cache), setItem: (_, value) => { saved = value; }
    });
    assert.doesNotMatch(saved, /obsoleteLink/);
    assert.equal(merged['2025_12_1'].length, 1);
    assert.equal(merged['2026_1_4'], undefined);
    assert.equal(merged['2026_2_2'], undefined);
    assert.equal(loadSchedule(data.schedule, data.meta, {getItem: () => '{'} )['2026_1_1'].length, 2);
});

const now = new Date('2026-12-24T00:00:00Z');
const members = { result: 'ok', data: { 1: { name: '甲' }, 2: { name: '乙' } } };
test('按日本年月跨年抓取两个月，处理替演、特殊标记及过滤', async () => {
    assert.deepEqual(monthsToFetch(now).at(-1), { year: 2027, month: 2 });
    assert.equal(monthsToFetch(new Date('2026-12-31T15:01Z')).at(-1).month, 3);
    const request = async (endpoint, { year, month } = {}) => endpoint === 'member/list' ? members :
        { result: 'ok', data: { thismonth: { [year + '_' + month + '_1']: [
            { parent_category: 1, title: '休館日' }, { parent_category: 1, title: '排除' }, { parent_category: 3 },
            { parent_category: '1', title: '劇場', member: '1,3', body: '12:00開場 <b>13:00</b>開演 乙 生誕祭 ※甲が休演となり、代わりに乙が出演いたします。' }
        ] } } };
    const result = await fetchSchedule({ members: {}, schedule: {}, meta: {} },
        { graduated: { 3: '丙' }, skipTitles: ['排除'] }, request, now);
    const day = result.schedule['2027_2_1'];
    assert.equal(day.length, 1);
    assert.equal(day[0].members, '3,2');
    assert.equal(day[0].subtitle, '乙 生誕祭');
    assert.equal(day[0].time, '13:00');
    assert.equal(result.meta.through, '2027-02');
});

test('请求失败、错误响应、空历史月份均不能覆盖原文件', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theater-test-'));
    const file = path.join(dir, 'data.js');
    t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
    const source = serialize(snapshot());
    fs.writeFileSync(file, source);
    for (const response of [null, { result: 'error' }, { result: 'ok', data: { thismonth: {} } }]) {
        let requests = 0;
        const request = async (endpoint, params) => {
            if (endpoint === 'member/list') return members;
            requests++;
            if (params.month < 10) {
                return { result: 'ok', data: { thismonth: {
                    ['2026_' + params.month + '_2']: [{ parent_category: '1', title: '新公演' }]
                } } };
            }
            if (!response) throw Error('timeout');
            return response;
        };
        await assert.rejects(build({ file, request, now }), /timeout|月份/);
        assert.equal(requests, 10);
        assert.equal(fs.readFileSync(file, 'utf8'), source);
        assert.deepEqual(readSnapshot(file), snapshot());
    }
});

test('全角标题、特别公演和共同出演筛选联动日历', () => {
    const data = snapshot();
    data.schedule['2026_1_1'][0].title = '「ＲＥＳＥＴ」公演';
    data.schedule['2026_1_1'][1].subtitle = '乙 生誕祭';
    const { store, cal, filter } = frontend(data);
    cal.shiftMonth(-12);
    const [first, second] = store.monthMap.get('2026-01');
    const count = () => filter.calendarDays.value.find(day => day.date === '2026-01-01').count;
    filter.selectedShow.value = filter.showOptions.value.find(o => o.label === 'RESET').key;
    assert.equal(filter.filtered.value[0], first);
    assert.equal(count(), 1);
    filter.setMode('special');
    assert.equal(count(), 0);
    filter.selectedShow.value = '';
    assert.equal(filter.filtered.value[0], second);
    filter.toggleMember('甲');
    assert.equal(count(), 0);
    filter.setMode('all');
    filter.toggleMember('乙');
    assert.equal(filter.filtered.value.length, 1);
    assert.equal(count(), 1);
});

test('保留周年场的毕业成员、分期名单和多人替演说明', () => {
    const lookup = { 甲: '1', 乙: '2', 丙: '3', 丁: 'guest-丁' };
    const special = parseEvent({ title: '周年公演', member: '1',
        body: '【出演者メンバー・OG】<br>甲・丁<br>※当日変更の場合あり。' }, lookup);
    assert.equal(special.members, '1,guest-丁');
    const event = parseEvent({ title: '元日公演',
        body: '【出演メンバー】<br>[20期研究生]甲<br/>[21期研究生]乙<br>※甲・乙が休演となり、代わりに丙・丁が出演いたします。' }, lookup);
    assert.equal(event.members, '3,guest-丁');
    assert.match(event.notice, /甲・乙が休演/);
    const all = parseEvent({ title: '特別公演', body: '【出演メンバー】AKB48 全メンバー・研究生<br>※甲は休演となります。' }, lookup);
    assert.equal(all.members, '');
    assert.match(all.notice, /全メンバー.*甲は休演/);
});

test('现役成员始终可选，其他成员只在有排期的年份显示', () => {
    const data = snapshot();
    data.members[4] = '丁';
    data.members[5] = '戊';
    data.meta.activeMemberIds = ['1', '4'];
    const { store } = frontend(data);
    assert.deepEqual([...store.membersForYear(2026)], ['甲', '丁', '乙']);
    assert.deepEqual([...store.membersForYear(2027)], ['甲', '丁', '丙']);
    assert.deepEqual([...store.membersForYear(2028)], ['甲', '丁']);
    assert.equal(store.counts(2027, '2026-12-24')['丙'], undefined);
});

test('旧快照没有现役名单时保留所选年份的实际出演者', () => {
    const { store } = frontend();
    assert.deepEqual([...store.membersForYear(2026)], ['甲', '乙']);
    assert.deepEqual([...store.membersForYear(2027)], ['丙']);
});

test('按剧目归类合并全角及空白，区分不同标题，并与成员、特别公演和日历联动', () => {
    const data = snapshot();
    data.schedule['2026_1_1'][0].title = '「ＲＥＳＥＴ」公演　';
    data.schedule['2026_1_1'][1].title = '「RESET 2」公演';
    data.schedule['2026_1_2'] = [{ ...event('18:30', '2'), title: '「Reset」公演', subtitle: '乙 生誕祭' }];
    const { cal, filter } = frontend(data);
    cal.shiftMonth(-12);
    assert.deepEqual(Array.from(filter.showOptions.value, o => [o.label, o.count]), [['RESET', 2], ['RESET 2', 1]]);
    filter.selectedShow.value = filter.showOptions.value[0].key;
    const dayCount = d => filter.calendarDays.value.find(e => e.date === d).count;
    assert.equal(filter.filtered.value.length, 2);
    assert.equal(dayCount('2026-01-01'), 1);
    filter.toggleMember('甲');
    assert.equal(dayCount('2026-01-02'), 0);
    filter.setMode('special');
    assert.equal(filter.filtered.value.length, 0);
    filter.toggleMember('甲');
    assert.equal(filter.filtered.value.length, 1);
    assert.equal(filter.showOptions.value[0].count, 2);
    cal.selectDate('2026-01-01');
    assert.equal(filter.filtered.value.length, 0);
});

test('跨月浏览时保留仍有排期的剧目，其他月份恢复全部公演', () => {
    const data = snapshot();
    data.schedule['2026_11_1'][0].title = '别的剧目';
    const { cal, filter } = frontend(data);
    filter.selectedShow.value = filter.showOptions.value[0].key;
    cal.shiftMonth(-1);
    assert.equal(filter.selectedShow.value, '公演');
    cal.shiftMonth(-1);
    assert.equal(filter.selectedShow.value, '');
    assert.equal(filter.filtered.value.length, 1);
    cal.shiftMonth(-2);
    assert.equal(filter.showOptions.value.length, 0);
});

const search = vm.runInNewContext(get('js/search.js') + '\n({memberAliases,searchMembers,searchKey})');
test('成员别名均可检索，兼容空格、带调拼音、异体字、片假名和新成员', () => {
    const names = search.memberAliases.map(row => row[0]);
    assert.equal(new Set(names).size, names.length);
    for (const [name, cn, py, latin, nick, nickLatin] of search.memberAliases) {
        for (const term of [cn, py, latin, latin.split(' ').reverse().join(' '), nick, nickLatin]) {
            assert.ok(term && search.searchMembers(names, term).has(name), name + ' ' + term);
        }
    }
    for (const term of ['小栗有以', 'Xiǎo Lì Yǒu Yǐ', 'XLYY', 'Ｙｕｉ Ｏｇｕｒｉ', 'ユイユイ', 'yui-yui']) {
        assert.deepEqual([...search.searchMembers(names, term)], ['小栗有以']);
    }
    assert.deepEqual([...search.searchMembers(names, 'airi')], ['佐藤綺星']);
    assert.deepEqual([...search.searchMembers(names, '高橋舞桜')], ['髙橋舞桜']);
    assert.deepEqual([...search.searchMembers(['新人甲'], '新人')], ['新人甲']);
    assert.equal(search.searchMembers(['新人甲'], 'yuiyui').size, 0);
});

test('输入只查找成员，点选后才创建标签、同步列表及日历，不重复添加', () => {
    const data = snapshot();
    data.members = {1: '佐藤綺星', 2: '小栗有以', 3: '奥本カイリ'};
    data.schedule['2027_1_1'] = [{...event('13:00'), title: '「ここからだ」公演', subtitle: '佐藤綺星 生誕祭'}, event('17:30', '3')];
    const {cal,filter,quick} = frontend(data);
    const [first] = cal.allEvents.value;
    const dots = () => filter.calendarDays.value.find(day => day.date === first.date).count;
    for (const term of ['ここからだ', 'Koko kara da', '生日', '生诞祭', 'RESET']) {
        quick.draft.value = term;
        assert.equal(quick.suggestions.value.length, 0);
        assert.equal(filter.filtered.value.length, 2);
    }
    for (const term of ['佐藤绮星', 'zuotengqixing', 'Airi', 'あいちゃん', 'Ai-chan']) {
        quick.draft.value = term;
        assert.deepEqual([...quick.suggestions.value], ['佐藤綺星']);
        assert.equal(filter.hasFilters.value, false);
        assert.equal(dots(), 2);
    }
    quick.pick('佐藤綺星');
    assert.equal(quick.draft.value, '');
    assert.equal(filter.filtered.value[0], first);
    assert.equal(dots(), 1);
    quick.draft.value = 'aichan';
    quick.pick('佐藤綺星');
    assert.equal(filter.selectedMembers.value.size, 1);
    quick.draft.value = 'kairi';
    quick.handleKey({key:'Enter', preventDefault() {}});
    assert.equal(filter.filtered.value.length, 0);
    filter.toggleMember('奥本カイリ');
    assert.equal(filter.filtered.value.length, 1);
});

test('键盘可取消或选择候选成员，输入法确认不会误选，候选受年份约束', () => {
    const {quick,cal,filter} = frontend();
    quick.draft.value = '甲';
    assert.equal(quick.suggestions.value.length, 0);
    cal.shiftMonth(-12);
    assert.deepEqual([...quick.suggestions.value], ['甲']);
    const press = (key, isComposing = false) => quick.handleKey({key, isComposing, preventDefault() {}});
    press('Enter', true);
    assert.equal(filter.selectedMembers.value.size, 0);
    press('Escape');
    assert.equal(quick.open.value, false);
    quick.draft.value = '甲';
    press('Enter');
    assert.deepEqual([...filter.selectedMembers.value], ['甲']);
});

test('查看本月公演忽略单日限制，按钮计数与返回整月后的成员、剧目筛选一致', () => {
    const {cal,filter} = frontend();
    cal.shiftMonth(-12);
    filter.toggleMember('乙');
    filter.selectedShow.value = filter.showOptions.value[0].key;
    cal.selectDate('2026-01-06');
    assert.equal(filter.filtered.value.length, 0);
    assert.equal(filter.monthResults.value.length, 2);
    filter.showMonth();
    assert.equal(cal.selectedDate.value, null);
    assert.equal(filter.filtered.value.length, 2);
    assert.equal(filter.selectedShow.value, '公演');
    assert.ok(filter.selectedMembers.value.has('乙'));
    filter.toggleMember('甲');
    assert.equal(filter.monthResults.value.length, 1);
    filter.setMode('special');
    assert.equal(filter.monthResults.value.length, 0);
});

test('与取共同出演，或取任一出演，日历、月计数和日期列表同步且不重复', async () => {
    const data = snapshot();
    data.schedule['2026_1_2'] = [event('14:00', '1'), event('18:00', '3')];
    const {cal,filter} = frontend(data);
    cal.shiftMonth(-12);
    const dayCount = day => filter.calendarDays.value.find(d => d.date === day).count;
    filter.toggleMember('甲');
    assert.equal(filter.canCombine.value, false);
    filter.toggleMember('乙');
    assert.equal(filter.canCombine.value, true);
    assert.equal(filter.logic.value, 'and');
    assert.equal(filter.filtered.value.length, 1);
    assert.equal(dayCount('2026-01-02'), 0);
    filter.logic.value = 'or';
    assert.equal(filter.monthResults.value.length, 3);
    assert.equal(dayCount('2026-01-01'), 2);
    assert.equal(dayCount('2026-01-02'), 1);
    cal.selectDate('2026-01-02');
    assert.equal(filter.filtered.value.length, 1);
    assert.equal(filter.monthResults.value.length, 3);
    filter.logic.value = 'and';
    assert.equal(filter.filtered.value.length, 0);
    assert.equal(cal.selectedDate.value, '2026-01-02');
    filter.logic.value = 'or';
    filter.selectedMembers.value.clear();
    await vue.Vue.nextTick();
    assert.equal(filter.logic.value, 'and');
    assert.equal(filter.canCombine.value, false);
    assert.equal(filter.filtered.value.length, 2);
});

test('剧目、特别公演、成员按条件组合，或模式仍遵守今日起', () => {
    const data = snapshot();
    data.schedule['2026_1_1'][1].title = 'RESET';
    data.schedule['2026_1_2'] = [{...event('14:00', '3'), subtitle:'丙 生誕祭'}, event('18:00', '1')];
    const {cal,filter,today} = frontend(data);
    cal.shiftMonth(-12);
    filter.selectedShow.value = 'reset';
    filter.toggleMember('甲');
    assert.equal(filter.filtered.value.length, 0);
    filter.logic.value = 'or';
    assert.equal(filter.filtered.value.length, 3);
    filter.setMode('special');
    assert.equal(filter.filtered.value.length, 4);
    filter.selectedMembers.value.clear();
    assert.equal(filter.filtered.value.length, 2);
    filter.toggleMember('甲');
    today.value = '2026-01-02';
    filter.setMode('future');
    assert.equal(filter.filtered.value.length, 1);
    assert.equal(filter.filtered.value[0].time, '17:00');
});

test('观看计划支持同日多场、跨年排序、跨筛选保留和刷新后恢复', () => {
    const {store, filter, cal, useWatchPlan} = frontend();
    const cache = new Map();
    const storage = {getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value)};
    const plan = useWatchPlan({...store, storage});
    const [noon, night] = store.monthMap.get('2026-01');
    const [later] = store.monthMap.get('2027-01');
    plan.toggle(later);
    plan.toggle(night);
    plan.toggle(noon);
    assert.equal(plan.count.value, 3);
    assert.equal(plan.days.value.length, 2);
    assert.equal(plan.days.value[0][1][0].time, '12:00');
    assert.equal(plan.days.value[0][1][1].time, '17:30');
    assert.equal(plan.summary.value, '3 场 · 2 天 · 3 位出演成员');
    filter.toggleMember('甲');
    cal.shiftMonth(-5);
    assert.equal(filter.filtered.value.length, 0);
    assert.equal(plan.count.value, 3);
    const restored = useWatchPlan({...store, storage});
    assert.ok(restored.includes(noon));
    assert.ok(restored.includes(night));
    assert.match(restored.text.value, /2026-01-01 [^\n]+\n12:00[^]*17:30[^]*2027-01-01/);
    restored.toggle(noon);
    assert.ok(!restored.includes(noon) && restored.includes(night));
    restored.clear();
    assert.equal(useWatchPlan({...store, storage}).count.value, 0);
});

test('更新后观看计划匹配最新阵容，撤销的场次保留提示，不会错配同日其他公演', () => {
    const {store, useWatchPlan} = frontend();
    const storage = {getItem() {return this.saved;}, setItem(key, text) {this.saved = text;}};
    const plan = useWatchPlan({...store, storage});
    for (const ev of store.monthMap.get('2026-01')) plan.toggle(ev);
    const data = snapshot();
    data.schedule['2026_1_1'] = [event('11:00'), {...event('13:00', '3'), subtitle:'丙 生誕祭', notice:'出演変更'}];
    const current = frontend(data).store;
    const restored = useWatchPlan({...current, storage});
    assert.equal(restored.count.value, 2);
    assert.match(restored.text.value, /丙 生誕祭[^]*出演変更/);
    assert.match(restored.text.value, /当前日程中未找到/);
    assert.equal(restored.days.value[0][1][1].missing, true);
    assert.equal(restored.includes(current.monthMap.get('2026-01')[0]), false);
    restored.toggle(restored.days.value[0][1][1]);
    assert.equal(restored.count.value, 1);
});

test('存储不可用、旧数据损坏和未定场次均可正常选择', () => {
    const {store, useWatchPlan, toEvent} = frontend();
    const plan = useWatchPlan({...store, storage:{ getItem: () => '{invalid' }});
    assert.equal(plan.count.value, 0);
    const ev = toEvent('2027_1_6', {title:'内容未定', members:''}, 0, {});
    store.monthMap.get('2027-01').push(ev);
    const temporary = useWatchPlan(store);
    temporary.toggle(ev);
    assert.ok(temporary.temporary.value);
    assert.equal(temporary.summary.value, '1 场 · 1 天 · 暂无成员名单');
    assert.match(temporary.text.value, /时间未定[^]*出演成员未公布/);
    temporary.toggle(ev);
    assert.equal(temporary.count.value, 0);
});

const poster = vm.runInNewContext(get('js/plan-image.js') + '\nplanPoster');
const posterLayout = days => poster.layout({
    measureText: text => ({width:Array.from(text).length * 15})
}, {days, missingText:'请核对官网'});

test('八场公演输出一张紧凑图片，同日场次和特别标注保持完整', () => {
    const names = Array.from({length:12}, (_, i) => '成员' + i);
    const days = Array.from({length:8}, (_, i) => [
        '2027-01-0' + (i + 1), [{title:'公演', time:'12:00', memberNames:names, subtitle:'生誕祭'}]
    ]);
    const image = posterLayout(days);
    assert.equal(image.pixelWidth, 1440);
    assert.ok(image.pixelHeight < 2600);
    assert.equal(image.cards.length, 8);
    for (const card of image.cards) {
        assert.deepEqual(Array.from(card.rows.flatMap(r => r.names || [])), names);
        assert.ok(card.rows.some(r => r.badge === '生誕祭'));
        assert.equal(card.rows.filter(r => r.kind === 'cast').length, 2);
    }
    days[3][1].push({...days[3][1][0], time:'17:30'});
    const {cards} = posterLayout(days);
    assert.equal(cards[4].time, '17:30');
    assert.equal(cards[4].date, cards[3].date);
    assert.ok(cards[4].y >= cards[3].y + cards[3].boxHeight);
});

test('图片保留未定时间、缺失场次和未公布名单，超长通知不会被截掉', () => {
    const notice = '出演変更'.repeat(850);
    const image = posterLayout([['2027-01-01', [
        {title:'内容未定', missing:true}, {title:'未定', memberNames:[]},
        {title:'公演', time:'17:00', memberNames:['甲'], notice}
    ]]]);
    const {cards} = image;
    assert.equal(cards[0].time, '未定');
    assert.ok(cards[0].rows.some(r => r.text === '请核对官网'));
    assert.ok(cards[1].rows.some(r => r.text === '出演成员未公布'));
    assert.equal(cards.slice(2).flatMap(c => c.rows).filter(r => r.kind === 'notice').map(r => r.text).join(''), notice);
    assert.equal(cards.length, 3);
    assert.ok(image.pixelHeight <= 8192 && cards.every(c => c.y + c.content < image.height));
});

test('完整日程在一张图片内分列，保留全部场次及原始顺序', () => {
    const {store} = frontend(readSnapshot(path.join(__dirname, '../js/data.js')));
    const events = [...store.monthMap.values()].flat();
    const days = new Map();
    for (const ev of events) {
        if (!days.has(ev.date)) days.set(ev.date, []);
        days.get(ev.date).push(ev);
    }
    const image = posterLayout(days);
    const cards = Array.from(image.cards);
    assert.ok(image.pixelWidth * image.pixelHeight <= 15000000);
    assert.ok(Math.max(image.pixelWidth, image.pixelHeight) <= 8192);
    assert.ok(cards[1].x > cards[0].x && cards[1].y === cards[0].y);
    assert.deepEqual(cards.map(card => [card.date, card.time]), events.map(ev => [ev.date, ev.time || '未定']));
    for (const [i, card] of cards.entries()) {
        assert.ok(card.y + card.boxHeight < image.height && card.content <= card.boxHeight);
        if (i) {
            const prev = cards[i - 1];
            assert.ok(card.y >= prev.y + prev.boxHeight || (card.y === prev.y && card.x > prev.x));
        }
        assert.equal(card.rows.filter(r => r.kind === 'title').map(r => r.text).join('').replace(/\s/g, ''),
            events[i].title.replace(/\s/g, ''));
        assert.deepEqual(Array.from(card.rows.flatMap(row => row.names || [])), Array.from(events[i].memberNames));
    }
});

test('分享完整单图 PNG，取消分享后仍可保存，关闭预览回收图片地址', async () => {
    const shared = [], released = [];
    const browser = {
        Vue:{reactive:s => s, onUnmounted() {}}, File, SCHEDULE_META:{updated:'2026-12-24'},
        document:{createElement:() => ({getContext:() => ({})})},
        URL:{createObjectURL:() => 'blob:preview', revokeObjectURL:url => released.push(url)},
        navigator:{
            canShare:({files}) => files[0].type === 'image/png',
            async share({files}) { shared.push(files[0]); throw {name:'AbortError'}; }
        }
    };
    const create = vm.runInNewContext(get('js/plan-image.js') + '\n' +
        'planPoster.layout = () => ({pixelWidth:1440, pixelHeight:2400}); planPoster.render = async () => png; usePlanImage',
        {...browser, png:new Blob(['page'], {type:'image/png'})});
    const {state, preview, share, reset} = create({count:2, days:[['2027-01-01', []]]}, {value:{open:true}});
    await preview();
    assert.equal(state.size, '1440 × 2400');
    assert.equal(state.canShare, true);
    await share();
    assert.equal(shared[0].name, 'AKB48-观看计划-2027-01-01.png');
    assert.equal(state.message, '');
    assert.equal(state.url, 'blob:preview');
    reset();
    assert.deepEqual(released, ['blob:preview']);
    delete browser.navigator.share;
    await preview();
    assert.equal(state.canShare, false);
    assert.ok(state.url);
});
