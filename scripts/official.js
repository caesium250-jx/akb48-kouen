'use strict';

const { setTimeout: wait } = require('node:timers/promises');
const BASE = 'https://www.akb48.co.jp';
const SCHEDULE_URL = BASE + '/about/schedule';
const transient = new Set(['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);

// 仅用于只读的 AKB48 官网查询。权限错误和格式变化不重试。
async function request(url, fields, { send = fetch, sleep = wait, attempts = 3, session } = {}) {
    const json = fields !== undefined;
    const label = new URL(url).pathname + (fields?.year ? ' ' + fields.year + '-' + fields.month : '');
    for (let n = 1; n <= attempts; n++) {
        let status;
        try {
            const response = await send(url, {
                redirect: session ? 'error' : 'follow',
                method: json ? 'POST' : 'GET',
                body: json ? new URLSearchParams(fields) : undefined,
                headers: {
                    Referer: SCHEDULE_URL, 'User-Agent': 'Mozilla/5.0',
                    'Accept-Language': 'ja', Accept: json ? 'application/json' : 'text/html',
                    ...(json && session ? formHeaders(session) : {})
                },
                signal: AbortSignal.timeout(20000)
            });
            status = response.status;
            if (!response.ok) {
                const err = new Error('HTTP ' + status);
                err.retryAfter = response.headers?.get('retry-after');
                await response.body?.cancel();
                throw err;
            }
            const content = await response.text();
            if (session) updateSession(session, response.headers, json ? '' : content);
            if (!json) return { status, data: content };
            try { return { status, data: JSON.parse(content) }; }
            catch { throw Error('HTTP ' + status + ' 响应不是 JSON'); }
        } catch (err) {
            const code = err.cause?.code || err.code || err.name;
            const retry = transient.has(code) || code === 'TimeoutError' || [408, 429, 500, 502, 503, 504].includes(status);
            const reason = code === 'EACCES' || code === 'EPERM' ? '网络访问受限，未收到官网响应' : err.message;
            const message = label + ' ' + reason + (code === 'Error' ? '' : ' (' + code + ')');
            let delay = 1000 * 2 ** (n - 1);
            if (err.retryAfter) {
                const ms = /^\d+$/.test(err.retryAfter) ? Number(err.retryAfter) * 1000 : Date.parse(err.retryAfter) - Date.now();
                if (Number.isFinite(ms)) delay = Math.max(ms, delay);
            }
            if (!retry || n === attempts || delay > 30000) throw Object.assign(new Error(message, { cause: err }), { status });
            console.warn(message + '，' + Math.ceil(delay / 1000) + ' 秒后重试');
            await sleep(delay);
        }
    }
}

const apiUrl = endpoint => BASE + '/public/api/' + endpoint + '/';

// 仅使用本次访问官网获得的匿名会话。Cookie 和表单令牌只保存在内存中。
function pageToken(html) {
    const source = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    for (const [tag] of source.matchAll(/<(?:meta|input)\b[^>]*>/gi)) {
        const attrs = {};
        for (const [, key, a, b, c] of tag.matchAll(/\s(name|content|value)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
            attrs[key.toLowerCase()] = a ?? b ?? c;
        }
        if (attrs.name === 'csrf-token' && attrs.content) return attrs.content;
        if (attrs.name === '_token' && attrs.value) return attrs.value;
    }
    return '';
}

function updateSession(session, headers, html) {
    for (const line of headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(';');
        const eq = pair.indexOf('=');
        if (eq < 1) continue;
        const name = pair.slice(0, eq).trim(), value = pair.slice(eq + 1).trim();
        const path = attrs.find(a => /^\s*path=/i.test(a))?.split('=')[1];
        if (path && !'/public/api/'.startsWith(path)) continue;
        if (!value || attrs.some(a => /^\s*max-age=-?0\s*$/i.test(a))) session.cookies.delete(name);
        else session.cookies.set(name, value);
    }
    if (html) session.token = pageToken(html);
}

function formHeaders({ cookies, token }) {
    const headers = { Origin: BASE, 'X-Requested-With': 'XMLHttpRequest' };
    if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => k + '=' + v).join('; ');
    if (token) headers['X-CSRF-TOKEN'] = token;
    else if (cookies.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = decodeURIComponent(cookies.get('XSRF-TOKEN'));
    return headers;
}

function createClient(send = fetch) {
    let active;
    async function start(options) {
        const session = { cookies: new Map(), token: '' };
        await request(SCHEDULE_URL, undefined, { ...options, send, session });
        return session;
    }
    return async function query(url, fields, options = {}) {
        if (fields === undefined) return request(url, undefined, { ...options, send });
        if (![apiUrl('member/list'), apiUrl('schedule/calendar')].includes(url)) throw Error('未知的官网接口');
        for (let round = 0; round < 2; round++) {
            const pending = active ??= start(options);
            const session = await pending;
            try {
                return await request(url, fields, { ...options, send, session });
            } catch (err) {
                if (err.status !== 419) throw err;
                if (active === pending) active = undefined;
                if (round === 1) {
                    const tokenType = session.token ? '页面令牌' : session.cookies.has('XSRF-TOKEN') ? 'XSRF Cookie' : '未发现令牌';
                    throw Error(err.message + ' · 已重新获取会话 · Cookie ' + session.cookies.size + ' 个 · ' + tokenType);
                }
            }
        }
    };
}

const officialRequest = createClient();
async function post(endpoint, fields = {}) {
    return (await officialRequest(apiUrl(endpoint), fields)).data;
}

function memberList(result) {
    const members = result?.data;
    if (result?.result !== 'ok' || !members || typeof members !== 'object' || Array.isArray(members) ||
        !Object.keys(members).length || Object.values(members).some(m => !m?.name?.trim())) {
        throw Error('成员列表无效');
    }
    return members;
}

function calendarDays(result, year, month) {
    const prefix = year + '_' + month + '_';
    const days = result?.data?.thismonth;
    if (result?.result !== 'ok' || !days || typeof days !== 'object' || (Array.isArray(days) && days.length)) {
        throw Error(prefix + ' 月份响应无效');
    }
    for (const [date, events] of Object.entries(days)) {
        const day = Number(date.split('_')[2]);
        if (date !== prefix + day || !Number.isInteger(day) || day < 1 ||
            day > new Date(Date.UTC(year, month, 0)).getUTCDate() || !Array.isArray(events) ||
            events.some(e => e?.parent_category == null)) throw Error('日历格式异常 ' + date);
    }
    return days;
}

module.exports = { request, createClient, apiUrl, post, memberList, calendarDays };
