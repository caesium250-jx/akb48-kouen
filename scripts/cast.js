'use strict';

const { request } = require('./official');
const history = require('./cast-history.json');
const BLOG = 'https://ameblo.jp/akihabara48/';
const normalize = s => s.normalize('NFKC').replace(/\s/g, '');
const titleKey = s => normalize(s).replace(/[「」]/g, '');
const names = s => s ? s.split('・') : [];
const plain = html => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\b[^>]*>|<\/(?:p|div|li|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&#(?:8658|x21d2);/gi, '⇒').normalize('NFKC');

function excluded(title, skipTitles = []) {
    const key = titleKey(title || '');
    return /^(休館日|休馆日)$|ファンイベント/.test(key) || skipTitles.some(t => titleKey(t) === key);
}

// 公告一律按日本日期及开演时间匹配。只有受影响的场次才变更，不推断同日晚场。
function applyChange(show, rule, lookup) {
    const { remove, add, partial, size, correction } = rule;
    const affected = [...names(remove), ...names(add), ...names(partial)];
    if (!affected.length || !affected.every(n => Object.hasOwn(lookup, n))) return false;
    const ids = new Set(show.members.split(',').filter(Boolean));
    if (partial && !ids.has(lookup[partial])) return false;
    if (remove && !names(remove).some(n => ids.has(lookup[n]))) return false;
    for (const n of names(remove)) ids.delete(lookup[n]);
    for (const n of names(add)) ids.add(lookup[n]);
    if (size && ids.size !== size) return false;
    show.members = [...ids].join(',');
    if (size || correction) return true;
    const note = partial ? '※' + partial + 'は一部出演。' :
        '※' + remove + 'が休演' + (add ? '、代わりに' + add + 'が出演' : '') + '。';
    if (!(show.notice || '').includes(note)) show.notice = [show.notice, note].filter(Boolean).join(' ');
    return true;
}

function reconcile(snapshot, config) {
    const { schedule, members, meta } = snapshot;
    const lookup = Object.fromEntries(Object.entries(members).map(([id, name]) => [name, id]));
    for (const [date, shows] of Object.entries(schedule)) {
        schedule[date] = shows.filter(s => !excluded(s.title, config.skipTitles));
        if (!schedule[date].length) delete schedule[date];
    }
    for (const rule of [...history, ...(meta.castChanges || [])]) {
        const matches = (schedule[rule.date] || []).filter(s =>
            s.time === rule.time && titleKey(s.title).includes(titleKey(rule.show)));
        if (matches.length === 1) applyChange(matches[0], rule, lookup);
    }
    return snapshot;
}

function articleLinks(html) {
    const links = new Map();
    for (const [, entry, content] of html.matchAll(/<a\b[^>]*\bhref=["'](?:https?:\/\/ameblo\.jp)?\/akihabara48\/entry-(\d+)\.html(?:[?#][^"']*)?["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const title = normalize(plain(content));
        if (title) links.set(entry, title);
    }
    if (!links.size) throw Error('找不到官方博客文章链接');
    return links;
}

// 只接受有日期、剧目、开演时间和明确姓名的变更。保留部分出演者。
function parseArticle(html, month, entry) {
    const text = plain(html).replace(/[ \t\r]/g, '').replace(/\n+/g, '\n');
    const rules = [];
    const day = /(?:(20\d\d)年)?(\d{1,2})[月/](\d{1,2})日?(?:\([^)\n]{1,6}\))?\)?(?:の)?\s*「([^」\n]+)」(?:公演)?\s*(\d{1,2}:\d\d(?:\/\d{1,2}:\d\d)*)(?:開演|公演)/g;
    const name = '[\\p{Script=Han}ぁ-んァ-ヶー々・]+';
    const pair = new RegExp('(?:【休演】|【変更前(?:の出演メンバー)?】|◎変更前の出演メンバー)\\s*(' + name +
        ')(?:\\(一部出演\\))?\\s*(?:【出演】|【変更後(?:の出演メンバー)?】|◎変更後の出演メンバー)\\s*(' + name + ')', 'u');
    const arrow = new RegExp('(?:^|\\n)(' + name + ')[⇒→](' + name + ')(?:\\n|$)', 'u');
    const partial = new RegExp('^に出演予定でした(' + name + ')ですが、[^。]{0,60}一部出演', 'u');
    const matches = [...text.matchAll(day)];
    for (const [i, m] of matches.entries()) {
        const section = text.slice(m.index + m[0].length, matches[i + 1]?.index ?? text.length)
            .slice(0, 200).split(/\n[■▼]?(?:20\d\d年)?\d{1,2}[月/]\d{1,2}/)[0];
        const swap = section.match(pair) || section.match(arrow);
        const part = section.match(partial);
        if (!swap && !part) continue;
        const year = m[1] || Number(month.slice(0, 4)) + (month.endsWith('12') && +m[2] === 1 ? 1 : 0);
        const date = [year, +m[2], +m[3]].join('_');
        for (const t of m[5].split('/')) {
            const rule = { entry, date, time: t.padStart(5, '0'), show: m[4] };
            if (swap) rules.push({ ...rule, remove: swap[1], add: swap[2] });
            else rules.push({ ...rule, partial: part[1] });
        }
    }
    return rules;
}

async function blogChanges(month, get = async url => (await request(url)).data) {
    const entries = new Map();
    for (let page = 1; page <= 12; page++) {
        const html = await get(BLOG + 'archive' + (page === 1 ? '' : page) + '-' + month + '.html');
        for (const [id, title] of articleLinks(html)) {
            if (/公演|劇場/.test(title) && /休演|一部出演|出演メンバー(?:の)?変更|出演メンバー追加/.test(title)) entries.set(id, title);
        }
        if (!html.includes('/akihabara48/archive' + (page + 1) + '-' + month + '.html')) break;
    }
    const changes = [];
    for (const entry of [...entries.keys()].sort()) {
        const parsed = parseArticle(await get(BLOG + 'entry-' + entry + '.html'), month, entry);
        if (!parsed.length && !history.some(r => r.entry === entry)) console.warn('需核对出演变更 · ' + BLOG + 'entry-' + entry + '.html');
        changes.push(...parsed);
    }
    return changes;
}

async function updateCast(snapshot, previous, config, scan = blogChanges) {
    // 2026 年 11 月以前已核对历史记录。保存变更，防止日历重抓或博客暂时不可用时恢复旧阵容。
    const cached = new Map();
    const keep = rule => {
        if (!history.some(r => r.entry === rule.entry)) cached.set([rule.entry, rule.date, rule.time, rule.show].join('|'), rule);
    };
    for (const r of previous.meta.castChanges || []) keep(r);
    const end = new Date(snapshot.meta.updated + 'T' + snapshot.meta.updatedTime + ':00+08:00');
    end.setUTCHours(end.getUTCHours() + 9);
    const current = end.getUTCFullYear() * 12 + end.getUTCMonth();
    const [y, m] = (previous.meta.blogThrough || '2026-11').split('-').map(Number);
    let complete = true;
    for (let i = Math.max(2026 * 12 + 10, Math.min(current - 1, y * 12 + m - 1)); i <= current; i++) {
        const month = Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
        try {
            const changes = await scan(month.replace('-', ''));
            for (const rule of changes) keep(rule);
            if (complete) snapshot.meta.blogThrough = month;
            console.log(month + ' 官方博客 · ' + changes.length + ' 条场次变更');
        } catch (err) {
            complete = false;
            console.warn('官方博客读取失败，保留已核实的变更 · ' + month + ' · ' + err.message);
        }
    }
    snapshot.meta.blogThrough ??= previous.meta.blogThrough;
    if (cached.size) snapshot.meta.castChanges = [...cached.values()].sort((a, b) => a.entry.localeCompare(b.entry));
    return reconcile(snapshot, config);
}

module.exports = { excluded, applyChange, reconcile, articleLinks, parseArticle, blogChanges, updateCast };
