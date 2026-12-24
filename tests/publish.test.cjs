const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { checkApi } = require('../scripts/check-api');
const { request, createClient, apiUrl } = require('../scripts/official');
const { fetchSchedule, readSnapshot } = require('../scripts/build-data');
const { buildSite, siteData } = require('../scripts/build-site');

test('检查脚本使用正式请求方法、东京年月及结构校验', async () => {
    let visits = 0;
    const replies = async (url, options) => {
        if (url.endsWith('/about/schedule')) {
            visits++;
            assert.equal(options.method, 'GET');
            return new Response('<meta content="form123" name="csrf-token">', {
                headers: { 'Set-Cookie': 'session=one; HttpOnly; Path=/; Secure' }
            });
        }
        if (options.method === 'POST') {
            assert.equal(options.headers['X-CSRF-TOKEN'], 'form123');
            assert.equal(options.headers.Origin, 'https://www.akb48.co.jp');
            assert.equal(options.redirect, 'error');
        } else assert.equal(options.headers.Cookie, undefined);
        if (url.endsWith('/member/list/')) {
            assert.equal(options.method, 'POST');
            assert.equal(String(options.body), '');
            assert.equal(options.headers.Cookie, 'session=one');
            return Response.json({ result: 'ok', data: { 1: { name: '甲' } } },
                { headers: { 'Set-Cookie': 'session=two; Path=/' } });
        }
        if (url.endsWith('/schedule/calendar/')) {
            assert.equal(options.method, 'POST');
            assert.equal(options.headers.Cookie, 'session=two');
            assert.equal(String(options.body), 'year=2027&month=1&category=0');
            return Response.json({ result: 'ok', data: { thismonth: {
                '2027_1_1': [{ parent_category: '1', title: '元日公演' }]
            } } });
        }
        assert.fail('unexpected request ' + url);
    };
    const results = await checkApi({ now: new Date('2026-12-31T15:03:00Z'),
        fetcher: createClient(replies) });
    assert.equal(visits, 1);
    assert.equal(results.length, 2);
    for (const row of results) assert.ok(row.ok, row.info);
    const wrong = await checkApi({ fetcher: async () => ({ status: 200, data: 'maintenance' }) });
    assert.ok(wrong.every(row => !row.ok));
});

test('读取失败时限制重试，尊重 Retry-After，权限错误和 HTML 响应直接报错', async () => {
    const delays = [];
    const url = 'https://example.org/';
    const replies = [new Response('', { status: 503 }), new Response('', { status: 429, headers: {
        'Retry-After': '5'
    } }), Response.json({ result: 'ok' })];
    const r = await request(url, {}, { send: async () => replies.shift(), sleep: async n => delays.push(n) });
    assert.deepEqual(delays, [1000, 5000]);
    assert.equal(r.data.result, 'ok');
    const sleep = async () => assert.fail('unexpected retry');
    await assert.rejects(request(url, {}, { sleep, send: async () => new Response('<html>') }), /不是 JSON/);
    await assert.rejects(request(url, {}, { sleep, send: async () => {
        throw new Error('fetch failed', { cause: { code: 'EACCES' } });
    } }), /EACCES/);
});

test('日常同步仅刷新重叠月份并补齐停更期间的空缺，保留历史数据', async () => {
    const old = { members: { 1: '甲' }, schedule: {
        '2026_1_1': [{ title: '保留' }], '2026_9_1': [{ title: '撤销' }]
    }, meta: { updated: '2026-10-05' } };
    const calls = [];
    const fake = async (endpoint, params) => {
        if (endpoint === 'member/list') return { result: 'ok', data: { 1: { name: '甲' } } };
        const month = params.year + '_' + params.month;
        calls.push(month);
        return { result: 'ok', data: { thismonth: {
            [month + '_2']: [{ parent_category: '1', title: '新记录' }]
        } } };
    };
    const result = await fetchSchedule(old, { skipTitles: [], graduated: {} }, fake, new Date('2026-12-24'), true);
    assert.deepEqual(result.meta.activeMemberIds, ['1']);
    assert.deepEqual(calls, ['2026_9', '2026_10', '2026_11', '2026_12', '2027_1', '2027_2']);
    assert.equal(result.schedule['2026_1_1'][0].title, '保留');
    assert.equal(result.schedule['2026_9_1'], undefined);
    assert.equal(result.schedule['2026_9_2'][0].title, '新记录');
});

test('发布包仅含公开资源，版本号和相对路径有效，完整保留日程', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theater-publish-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    buildSite(dir);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    assert.match(html, /js\/data\.js\?v=[\da-f]{12}/);
    for (const page of ['index.html', 'intro.html']) {
        const source = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
        const built = fs.readFileSync(path.join(dir, page), 'utf8');
        for (const asset of page === 'index.html' ? ['css/style.css', 'js/app.js'] : ['css/style.css']) {
            const versioned = new RegExp(asset + '[?]v=[a-f0-9]{12}"');
            assert.match(source, versioned);
            assert.match(built, versioned);
        }
    }
    for (const [, link] of html.matchAll(/\s(?:href|src)="((?:css|js)\/[^"?]+)/g)) {
        assert.ok(fs.existsSync(path.join(dir, link)), link);
    }
    assert.deepEqual(fs.readdirSync(dir).sort(), ['css', 'index.html', 'intro.html', 'js']);
    const guide = fs.readFileSync(path.join(dir, 'intro.html'), 'utf8');
    assert.match(html, /<option value="">全部公演<\/option>/);
    assert.match(guide, /「全部公演」/);
    assert.doesNotMatch(guide, /录像|回放|local-only|build-data\.js|本地更新与发布/);
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../intro.html'), 'utf8'), /本地更新与发布/);
    const generated = readSnapshot(path.join(dir, 'js/data.js'));
    const local = readSnapshot(path.join(__dirname, '../js/data.js'));
    assert.deepEqual(Object.keys(generated.schedule), Object.keys(local.schedule));
    assert.deepEqual(generated.members, local.members);
    assert.equal(Object.values(generated.schedule).flat().length, Object.values(local.schedule).flat().length);
    assert.doesNotMatch(html, /录像|回放|剧场公告|日程变动|news\.js|change-note/);
    assert.deepEqual(generated.meta.activeMemberIds, local.meta.activeMemberIds);
    assert.ok(!fs.existsSync(path.join(dir, 'js/news.js')));
    assert.doesNotMatch(JSON.stringify(generated), /videoUrl|bilibili\.com/);
    assert.throws(() => buildSite(dir, { publish: true, now: new Date('2099-01-01') }), /尚未同步/);
    fs.writeFileSync(path.join(dir, 'private.txt'), 'test');
    assert.throws(() => buildSite(dir), /额外文件/);
    assert.ok(fs.existsSync(path.join(dir, 'private.txt')));
});

test('发布时只导出公开字段，旧快照中的私有链接和场次索引不进入网站', () => {
    const result = siteData({
        members: { 1: '甲' },
        schedule: { '2026_7_1': [{ title: '公演', members: '1', newOn: '2026-06-28',
            sourceId: 'internal', videoUrl: 'https://example.org/private' }] },
        meta: { updated: '2026-06-28', slots: { private: 'old' } }
    });
    assert.doesNotMatch(result, /videoUrl|private|sourceId|slots/);
    assert.doesNotMatch(result, /newOn|castChange|changes/);
});

test('419 时重建一次匿名会话，解码 XSRF 头并保留原 Cookie 编码', async () => {
    let visits = 0, posts = 0;
    const query = createClient(async (url, { headers, method }) => {
        if (method === 'GET') {
            const response = new Response('<html></html>');
            response.headers.append('Set-Cookie', 'session=' + (++visits) + '; Path=/; HttpOnly');
            response.headers.append('Set-Cookie', 'XSRF-TOKEN=a%3D%3D; Path=/; Secure');
            return response;
        }
        assert.equal(headers['X-XSRF-TOKEN'], 'a==');
        assert.equal(headers.Cookie, 'session=' + visits + '; XSRF-TOKEN=a%3D%3D');
        posts++;
        return posts === 1 ? new Response('Expired', { status: 419 }) : Response.json({ result: 'ok' });
    });
    assert.equal((await query(apiUrl('member/list'), {}, { attempts: 1 })).status, 200);
    assert.equal((await query(apiUrl('schedule/calendar'), { year: 2026, month: 12 })).status, 200);
    assert.equal(visits, 2);
    assert.equal(posts, 3);
    await assert.rejects(query('https://example.org/', {}), /未知的官网接口/);
});

test('连续 419 后停止，不在错误消息中输出会话内容', async () => {
    let calls = 0;
    const query = createClient(async (_, { method, headers }) => {
        calls++;
        if (method === 'GET') return new Response("<input name='_token' value='secret-form'>", {
            headers: { 'Set-Cookie': 'session=secret-session; Path=/' }
        });
        assert.equal(headers['X-CSRF-TOKEN'], 'secret-form');
        return new Response('secret-response', { status: 419 });
    });
    await assert.rejects(query(apiUrl('member/list'), {}), err => {
        assert.match(err.message, /419.*Cookie 1 个.*页面令牌/);
        assert.doesNotMatch(err.message, /secret/);
        return true;
    });
    assert.equal(calls, 4);
});
