'use strict';

const fs = require('node:fs');
const { apiUrl, createClient, memberList, calendarDays } = require('./official');

// 只读检查：复用更新脚本的 HTTP 方法、表单参数和结构校验。
async function checkApi({ now = new Date(), fetcher = createClient() } = {}) {
    const japan = new Date(now.getTime() + 9 * 3600000);
    const year = japan.getUTCFullYear(), month = japan.getUTCMonth() + 1;
    const checks = [
        ['成员', apiUrl('member/list'), {}, data => Object.keys(memberList(data)).length + ' 位成员'],
        [year + '-' + month + ' 日历', apiUrl('schedule/calendar'), { year, month, category: '0' }, data => {
            const events = Object.values(calendarDays(data, year, month)).flat();
            if (!events.length) throw Error('当月无任何日程');
            const theater = events.filter(e => String(e.parent_category) === '1' && !['休館日', '休馆日'].includes(e.title));
            if (!theater.length) throw Error('当月无可识别的剧场公演');
            return events.length + ' 条日程，含 ' + theater.length + ' 场剧场公演';
        }]
    ];
    async function run([label, url, fields, validate]) {
        const start = Date.now();
        let http = '';
        try {
            const { status, data } = await fetcher(url, fields, { attempts: 1 });
            http = 'HTTP ' + status + ' · ';
            return { label, ok: true, info: http + validate(data), ms: Date.now() - start };
        } catch (error) {
            return { label, ok: false, info: http + error.message, ms: Date.now() - start };
        }
    }
    // 与正式同步一致，按顺序请求成员和日历，避免会话发生轮换时相互覆盖。
    return [await run(checks[0]), await run(checks[1])];
}

if (require.main === module) {
    checkApi().then(rows => {
        const lines = rows.map(r => '- ' + r.label + ' · ' + (r.ok ? '通过' : '失败') + ' · ' + r.info + ' · ' + r.ms + ' ms');
        console.log(lines.join('\n'));
        if (process.argv.includes('--report')) {
            const file = require('node:path').join(__dirname, '..', '官网接口测试结果.txt');
            fs.writeFileSync(file, new Date().toISOString() + ' · Node ' + process.version + '\n' + lines.join('\n') + '\n');
            console.log('\n已保存到 官网接口测试结果.txt');
        }
        if (process.env.GITHUB_STEP_SUMMARY) {
            fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### AKB48 官网连接测试\n\n' + lines.join('\n') + '\n');
        }
        if (rows.some(r => !r.ok)) process.exitCode = 1;
    });
}
module.exports = { checkApi };
