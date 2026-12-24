'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Script } = require('node:vm');
const { readSnapshot, serialize } = require('./build-data');
const root = path.resolve(__dirname, '..');
const assets = [
    'css/style.css', 'css/theater.svg', 'css/ticket.svg',
    'js/vendor/vue.global.prod.js', 'js/vendor/vue.LICENSE.txt',
    'js/search.js', 'js/composables.js', 'js/plan-image.js', 'js/app.js', 'js/data.js'
];
const pages = ['index.html', 'intro.html'];
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

function siteData(snapshot) {
    const { members, schedule } = structuredClone(snapshot);
    const { updated, updatedTime, from, through, activeMemberIds } = snapshot.meta;
    const meta = { updated, updatedTime, from, through, activeMemberIds };
    if (!meta.updated || !Object.keys(members).length || !Object.keys(schedule).length) throw Error('缺少日程数据');
    for (const [key, shows] of Object.entries(schedule)) {
        if (!Array.isArray(shows) || !shows.length) throw Error('无效日程');
        schedule[key] = shows.map(ev => {
            if (!ev.title?.trim() || typeof ev.members !== 'string') throw Error('公演信息不完整');
            const { title, time, members, notice, subtitle } = ev;
            return { title, time, members, notice, subtitle };
        });
    }
    return serialize({ members, schedule, meta });
}

function buildSite(dest = path.join(root, 'dist'), { publish = false, now = new Date() } = {}) {
    // 仅写入公开清单内的文件，遇到额外文件就停止，避免误传或误删。
    const output = new Map(assets.map(file => [file, read(file)]));
    const snapshot = readSnapshot(path.join(root, 'js/data.js'));
    const month = new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 7);
    if (publish && (!snapshot.meta.through || snapshot.meta.through < month)) {
        throw Error('日程尚未同步至本月，保留原站点。请检查官网接口和更新日志。');
    }
    output.set('js/data.js', siteData(snapshot));
    for (const [file, data] of output) {
        if (file.endsWith('.js')) new Script(data, { filename: file });
    }
    for (const page of pages) {
        const html = read(page).replace(/<!-- local-only:start -->[\s\S]*?<!-- local-only:end -->/g, '');
        const versioned = html.replace(/(\s(?:href|src)=")((?:js|css)\/[^"?]+)(?:\?v=[\da-f]+)?"/g, (_, attr, file) => {
            if (!output.has(file)) throw Error('缺少静态资源 ' + file);
            const hash = createHash('sha256').update(output.get(file)).digest('hex').slice(0, 12);
            return attr + file + '?v=' + hash + '"';
        });
        output.set(page, versioned);
    }
    if (fs.existsSync(dest)) {
        if (fs.lstatSync(dest).isSymbolicLink()) throw Error('输出目录不能是符号链接');
        for (const rel of fs.readdirSync(dest, { recursive: true })) {
            const entry = fs.lstatSync(path.join(dest, rel));
            const name = rel.split(path.sep).join('/');
            if (entry.isSymbolicLink() || !(entry.isDirectory() ? ['css', 'js', 'js/vendor'].includes(name) : output.has(name))) {
                throw Error('发布目录含额外文件，请检查 ' + name);
            }
        }
    }
    for (const [name, content] of output) {
        const file = path.join(dest, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }
    const summary = '发布包 ' + output.size + ' 个文件，日程同步于 ' + snapshot.meta.updated +
        '，共 ' + Object.values(snapshot.schedule).flat().length + ' 场公演';
    console.log(summary);
    if (publish && process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
    }
}
if (require.main === module) buildSite(undefined, { publish: process.argv.includes('--publish') });
module.exports = { buildSite, siteData };
