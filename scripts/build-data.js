#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { post, memberList, calendarDays } = require('./official.js');
const { excluded, reconcile, updateCast } = require('./cast.js');
const DATA = path.join(__dirname, '../js/data.js');
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const pad = n => String(n).padStart(2, '0');
const localDate = (date, hours) => new Date(date.getTime() + hours * 3600000).toISOString().slice(0, 10);
const monthKey = (year, month) => year + '_' + month;
const dateOrder = (a, b) => a.localeCompare(b, 'en', { numeric: true });

function monthsToFetch(now, lastUpdate) {
    const [year, month] = localDate(now, 9).split('-').map(Number);
    const months = [];
    // 日常更新从上次成功日期的前一个月开始，长时间停更也会补齐缺口。
    let first = 2026 * 12;
    if (lastUpdate && lastUpdate <= localDate(now, 9) && Number.isFinite(Date.parse(lastUpdate))) {
        const [y, m] = lastUpdate.split('-').map(Number);
        first = Math.max(first, y * 12 + m - 2);
    }
    for (let i = first; i <= year * 12 + month - 1 + 2; i++) {
        months.push({ year: Math.floor(i / 12), month: i % 12 + 1 });
    }
    return months;
}

function parseEvent(event, nameToId) {
    const title = event.title || '公演内容未定';
    const text = String(event.body || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
    const time = (text.match(/(\d{2}:\d{2})\s*開演/) ||
        (title !== '公演内容未定' && text.match(/(\d{2}:\d{2})/)))?.[1] || '';
    const ids = new Set(String(event.member || '').split(',').map(id => id.trim()).filter(Boolean));
    const notes = [];
    // 周年和元日公演有时只在正文列出毕业成员或按期别分行的名单。
    const cast = text.match(/【出演(?:者)?メンバー(?:・OG)?】\s*([^※【]+)/)?.[1]?.trim();
    if (cast) {
        const names = cast.replace(/\[\d+期(?:研究)?生\]/g, '').split(/[・\n]/)
            .map(n => n.replace(/\s/g, '')).filter(Boolean);
        if (names.length && names.every(n => Object.hasOwn(nameToId, n))) {
            for (const name of names) ids.add(nameToId[name]);
        } else if (/全メンバー/.test(cast)) notes.push(cast);
    }
    for (const [line] of text.matchAll(/※[^※。\n]*(?:休演|一部出演)[^※。\n]*。/g)) {
        notes.push(line);
        const absent = line.match(/^※(.+?)(?:が|は)休演となります。$/);
        if (absent) {
            for (const name of absent[1].replace(/\s/g, '').split('・')) ids.delete(nameToId[name]);
        }
        const swap = line.match(/^※(.+?)が休演(?:となり)?、(?:代わりに(?:一部とはなりますが)?)?(.+?)が(?:代わりに)?出演(?:いたします|します)?。$/);
        if (!swap || !ids.size) continue;
        const [out, into] = swap.slice(1).map(group => group.replace(/\s/g, '').split('・'));
        if (![...out, ...into].every(name => Object.hasOwn(nameToId, name))) continue;
        for (const name of out) ids.delete(nameToId[name]);
        for (const name of into) ids.add(nameToId[name]);
    }
    let subtitle = '';
    for (const name of Object.keys(nameToId).sort((a, b) => b.length - a.length)) {
        const escaped = name.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
        const match = text.match(new RegExp(escaped + '\\s+(生誕祭|卒業公演)'));
        if (match) { subtitle = name + ' ' + match[1]; break; }
    }
    if (!subtitle && title.includes('卒業公演')) subtitle = title.replace('卒業公演', '').trim() + ' 卒業公演';
    if (!subtitle && text.includes('生誕祭')) subtitle = '生誕祭';
    const sourceId = event.schedule_id || event.id;
    return { title, time, members: [...ids].join(','), notice: notes.join(' '), subtitle,
        ...(sourceId ? { sourceId: String(sourceId) } : {}) };
}

// 日历接口按月返回完整快照。任意月份不可信时放弃整次更新。
async function fetchSchedule(previous, config, request = post, now = new Date(), recent = false) {
    const official = memberList(await request('member/list'));
    const members = { ...previous.members, ...config.graduated };
    for (const [id, member] of Object.entries(official)) {
        members[id] = member.name.replace(/\s+/g, '');
    }
    const lookup = Object.fromEntries(Object.entries(members).map(([id, name]) => [name, id]));
    const months = monthsToFetch(now, recent && previous.meta.updated);
    const first = months[0].year * 12 + months[0].month;
    const schedule = Object.fromEntries(Object.entries(previous.schedule).filter(([key]) => {
        const [y, m] = key.split('_').map(Number);
        return y * 12 + m < first;
    }));
    for (const { year, month } of months) {
        const prefix = monthKey(year, month) + '_';
        let days;
        try {
            const result = await request('schedule/calendar', { year, month, category: '0' });
            days = calendarDays(result, year, month);
        } catch (error) {
            throw new Error(year + '-' + pad(month) + ' 日历读取失败 · ' + error.message, { cause: error });
        }
        for (const [date, events] of Object.entries(days)) {
            const shows = events.filter(e => String(e.parent_category) === '1' &&
                !excluded(e.title, config.skipTitles));
            if (shows.length) schedule[date] = shows.map(e => parseEvent(e, lookup));
        }
        const hasMonth = data => Object.keys(data).some(k => k.startsWith(prefix));
        const monthLabel = year + '-' + pad(month);
        if (monthLabel === localDate(now, 9).slice(0, 7) && !Object.values(days).some(events => events.length)) {
            throw Error(monthLabel + ' 当前月份日历为空');
        }
        if (hasMonth(previous.schedule) && !hasMonth(schedule) &&
            (monthLabel < localDate(now, 9).slice(0, 7) || !Object.values(days).some(events => events.length))) {
            throw Error(prefix + ' 已有公演的月份意外返回空数据');
        }
    }
    if (!Object.keys(schedule).length) throw Error('没有可写入的公演');
    const last = months.at(-1);
    return { members, schedule, meta: {
        activeMemberIds: Object.keys(official), updated: localDate(now, 8),
        updatedTime: new Date(now.getTime() + 8 * 3600000).toISOString().slice(11, 16),
        from: '2026-01', through: last.year + '-' + pad(last.month)
    } };
}

// 每个常量都是 JSON，读取历史数据时无需执行脚本。
function readSnapshot(file) {
    if (!fs.existsSync(file)) return { members: {}, schedule: {}, meta: {} };
    const source = read(file);
    function field(key) {
        const match = source.match(new RegExp('^const ' + key + ' = (\\{[\\s\\S]*?\\});\\r?$', 'm'));
        if (!match) throw Error('无法读取 ' + key);
        return JSON.parse(match[1]);
    }
    return { members: field('MEMBER_MAP'), schedule: field('EMBEDDED_DATA'), meta: field('SCHEDULE_META') };
}

function serialize({ members, schedule, meta }) {
    const rows = Object.keys(schedule).sort(dateOrder).map(k => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(schedule[k]));
    return '// 自动生成，请编辑 scripts 目录中的配置。\nconst MEMBER_MAP = ' + JSON.stringify(members, null, 2) +
        ';\nconst EMBEDDED_DATA = {\n' + rows.join(',\n') + '\n};\nconst SCHEDULE_META = ' + JSON.stringify(meta, null, 2) + ';\n';
}

async function build({ file = DATA, request = post, now = new Date(), recent = false, repair = false, scan } = {}) {
    const previous = readSnapshot(file);
    const config = JSON.parse(read(path.join(__dirname, 'config.json')));
    if (!isObject(config.graduated) || !Array.isArray(config.skipTitles)) throw Error('配置无效');
    const result = repair ? reconcile(previous, config) :
        await updateCast(await fetchSchedule(previous, config, request, now, recent), previous, config, scan);
    if (!Object.keys(result.schedule).length) throw Error('没有可写入的公演');
    const output = serialize(result);
    const temp = file + '.' + process.pid + '.tmp';
    try {
        fs.writeFileSync(temp, output, { flag: 'wx' });
        readSnapshot(temp);
        fs.renameSync(temp, file);
    } finally {
        fs.rmSync(temp, { force: true });
    }
    console.log('已保存 ' + Object.values(result.schedule).flat().length + ' 场公演');
}

if (require.main === module) {
    const repair = process.argv.includes('--repair');
    console.log(repair ? '正在复核已有公演数据…' : '正在同步 AKB48 官方日程和成员…');
    build({ recent: process.argv.includes('--recent'), repair }).catch(error => {
        console.error('日程更新失败，已保留原文件。', error.message);
        process.exitCode = 1;
    });
}
module.exports = { build, monthsToFetch, fetchSchedule, parseEvent, readSnapshot, serialize };
