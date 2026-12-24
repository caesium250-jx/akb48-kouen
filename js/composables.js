'use strict';

const { ref, computed } = Vue;
const STORAGE_KEY = 'akb48_theater_data';
const pad = n => String(Number(n)).padStart(2, '0');
const iso = date => date.toISOString().slice(0, 10);
const beijingToday = () => iso(new Date(Date.now() + 8 * 3600000));
const weekday = ds => '星期' + '日一二三四五六'[new Date(ds + 'T00:00:00Z').getUTCDay()];
const shortDate = ds => Number(ds.slice(5, 7)) + '月' + Number(ds.slice(8)) + '日';
const monthOf = key => {
  const [year, month] = key.split('_');
  return year + '-' + pad(month);
};

function loadSchedule(embedded, meta, storage) {
  const merged = {};
  try {
    const cache = JSON.parse(storage.getItem(STORAGE_KEY) || '{}');
    for (const [key, events] of Object.entries(cache || {})) {
      if (!/^\d{4}_\d{1,2}_\d{1,2}$/.test(key) || !Array.isArray(events)) continue;
      const [year, month, day] = key.split('_').map(Number);
      if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) continue;
      // 成功获取过的整月以新快照为准，包括被撤销后已不存在的日期。
      if (monthOf(key) >= meta.from && monthOf(key) <= meta.through) continue;
      merged[key] = events.filter(e => typeof e?.title === 'string' && (!e.members || typeof e.members === 'string'))
        .map(({ title, time, members, subtitle, notice }) =>
          ({ title, time, members, subtitle, notice }));
    }
  } catch { /* 浏览器禁用存储或旧数据损坏 */ }
  Object.assign(merged, embedded);
  for (const [key, shows] of Object.entries(merged)) {
    merged[key] = shows.filter(e => !['休館日', '休馆日'].includes(e.title));
    if (!merged[key].length) delete merged[key];
  }
  try { storage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch { /* 仍可使用内嵌数据 */ }
  return merged;
}

function toEvent(key, ev, index, names) {
  const date = monthOf(key) + '-' + pad(key.split('_')[2]);
  const hasTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(ev.time);
  const china = hasTime ? new Date(Date.parse(date + 'T' + ev.time + ':00+09:00') + 8 * 3600000).toISOString() : null;
  const memberIds = [...new Set((ev.members || '').split(',').filter(Boolean))];
  return {
    ...ev, id: key + '-' + index, date: china?.slice(0, 10) || date, time: china?.slice(11, 16) || '',
    title: ev.title.trim() || '内容待定', location: 'AKB48剧场',
    memberIds, memberNames: memberIds.map(id => names[id]).filter(Boolean)
  };
}

function useDataStore() {
  let storage;
  try { storage = window.localStorage; } catch { /* file:// 可能禁用存储 */ }
  const schedule = loadSchedule(EMBEDDED_DATA, SCHEDULE_META, storage);
  const events = Object.entries(schedule).flatMap(([key, shows]) =>
    shows.map((show, index) => toEvent(key, show, index, MEMBER_MAP))
  ).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const monthMap = new Map();
  for (const ev of events) {
    const month = ev.date.slice(0, 7);
    if (!monthMap.has(month)) monthMap.set(month, []);
    monthMap.get(month).push(ev);
  }
  // 现役成员即使还没有排期也可筛选。历史成员和嘉宾只在出演年份列出。
  const active = (SCHEDULE_META.activeMemberIds || []).map(id => MEMBER_MAP[id]).filter(Boolean);
  function membersForYear(year) {
    const names = new Set(active);
    for (const ev of events) {
      if (ev.date.slice(0, 4) !== String(year)) continue;
      for (const name of ev.memberNames) names.add(name);
    }
    return [...names];
  }
  function counts(year, today) {
    const stats = {};
    for (const ev of events) {
      if (ev.date.slice(0, 4) !== String(year) || ev.date >= today) continue;
      for (const name of ev.memberNames) stats[name] = (stats[name] || 0) + 1;
    }
    return stats;
  }
  return { monthMap, storage, months: [...monthMap.keys()], membersForYear, counts };
}

function calendarGrid(year, month, today, marked) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = first.getUTCDay();
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((length + offset) / 7) * 7 }, (_, i) => {
    const dt = new Date(Date.UTC(year, month - 1, 1 + i - offset));
    const date = iso(dt);
    return { date, day: dt.getUTCDate(), inMonth: dt.getUTCMonth() + 1 === month,
      isToday: date === today, count: marked.get(date) || 0 };
  });
}

function useCalendar(store, today) {
  const nearestMonth = computed(() => {
    const current = today.value.slice(0, 7);
    return store.months.find(m => m >= current) || store.months.at(-1) || current;
  });
  const period = ref(nearestMonth.value);
  const year = computed(() => Number(period.value.slice(0, 4)));
  const month = computed(() => Number(period.value.slice(5)));
  const selectedDate = ref(null);
  const allEvents = computed(() => store.monthMap.get(period.value) || []);
  function shiftMonth(step) {
    period.value = iso(new Date(Date.UTC(year.value, month.value - 1 + step, 1))).slice(0, 7);
    selectedDate.value = null;
  }
  function selectDate(date) {
    period.value = date.slice(0, 7);
    selectedDate.value = date === selectedDate.value ? null : date;
  }
  return { nearestMonth, period, year, month, allEvents, selectedDate, shiftMonth, selectDate };
}

function useFilter(store, calendar, today) {
  const selectedMembers = ref(new Set());
  const logic = ref('and');
  const mode = ref('all');
  const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s/g, '');
  const selectedShow = ref('');
  const showOptions = computed(() => {
    const shows = new Map();
    for (const { title } of calendar.allEvents.value) {
      const key = normalize(title);
      if (!shows.has(key)) {
        const label = title.normalize('NFKC').replace(/^「(.+)」公演$/, '$1');
        shows.set(key, { key, label, count: 0 });
      }
      shows.get(key).count++;
    }
    return [...shows.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ja'));
  });
  // 跨月保留同一剧目，缺少排期时恢复全部，避免下拉框出现空选项。
  Vue.watch(showOptions, options => {
    if (selectedShow.value && !options.some(o => o.key === selectedShow.value)) selectedShow.value = '';
  }, { flush: 'sync' });
  const selectedShowLabel = computed(() => showOptions.value.find(o => o.key === selectedShow.value)?.label);
  // 日期与“今日起”限定时间范围，成员、剧目、特别公演作为独立条件。
  const conditions = computed(() => {
    const checks = [];
    const show = selectedShow.value;
    if (show) checks.push(ev => normalize(ev.title) === show);
    if (mode.value === 'special') {
      checks.push(ev => Boolean(ev.subtitle) || /卒業|生誕祭|特別|周年|元日/.test(ev.title));
    }
    for (const name of selectedMembers.value) checks.push(ev => ev.memberNames.includes(name));
    return checks;
  });
  const hasFilters = computed(() => Boolean(conditions.value.length ||
    calendar.selectedDate.value || mode.value === 'future'));
  const canCombine = computed(() => conditions.value.length >= 2);
  Vue.watch(conditions, checks => {
    if (!checks.length) logic.value = 'and';
  });
  function matches(ev) {
    if (mode.value === 'future' && ev.date < today.value) return false;
    const checks = conditions.value;
    if (!checks.length) return true;
    return logic.value === 'or' ? checks.some(check => check(ev)) : checks.every(check => check(ev));
  }
  const calendarDays = computed(() => {
    const marked = new Map();
    for (const offset of [-1, 0, 1]) {
      const key = iso(new Date(Date.UTC(calendar.year.value, calendar.month.value - 1 + offset, 1))).slice(0, 7);
      for (const ev of store.monthMap.get(key) || []) {
        if (matches(ev)) marked.set(ev.date, (marked.get(ev.date) || 0) + 1);
      }
    }
    return calendarGrid(calendar.year.value, calendar.month.value, today.value, marked);
  });
  // 月份按钮和日期列表共用剧目、成员、范围条件，只有列表再限定到某一天。
  const monthResults = computed(() => calendar.allEvents.value.filter(matches));
  const filtered = computed(() => calendar.selectedDate.value
    ? monthResults.value.filter(ev => ev.date === calendar.selectedDate.value)
    : monthResults.value);
  function showMonth() {
    calendar.selectedDate.value = null;
  }
  const groupedEvents = computed(() => {
    const groups = new Map();
    for (const ev of filtered.value) {
      if (!groups.has(ev.date)) groups.set(ev.date, []);
      groups.get(ev.date).push(ev);
    }
    return [...groups];
  });
  function toggleMember(name) {
    const members = selectedMembers.value;
    if (members.has(name)) members.delete(name);
    else members.add(name);
  }
  function setMode(value) {
    mode.value = value;
    if (value === 'future') calendar.selectedDate.value = null;
    if (value === 'future' && calendar.period.value < today.value.slice(0, 7)) {
      calendar.period.value = today.value.slice(0, 7);
    }
  }
  return { mode, setMode, logic, canCombine, calendarDays, selectedMembers, toggleMember, filtered, groupedEvents,
    monthResults, showMonth, selectedShow, selectedShowLabel, showOptions, hasFilters };
}

// 输入仅用于缩小候选名单。点选或按回车才添加成员，重复选择不会取消已有标签。
function useMemberPicker(roster, selectedMembers) {
  const draft = ref('');
  const activeIndex = ref(0);
  const suggestions = computed(() => searchKey(draft.value)
    ? [...searchMembers(roster.value, draft.value)] : []);
  const open = computed(() => Boolean(searchKey(draft.value)));
  function dismiss() {
    draft.value = '';
  }
  Vue.watch(suggestions, () => { activeIndex.value = 0; }, { flush: 'sync' });
  function pick(name) {
    if (!suggestions.value.includes(name)) return;
    selectedMembers.value.add(name);
    dismiss();
  }
  function handleKey(event) {
    if (event.isComposing || !open.value) return;
    const { key } = event;
    if (!['Escape', 'Enter', 'ArrowDown', 'ArrowUp'].includes(key)) return;
    event.preventDefault();
    if (key === 'Escape') return dismiss();
    const count = suggestions.value.length;
    if (!count) return;
    if (key === 'Enter') return pick(suggestions.value[activeIndex.value]);
    activeIndex.value = (activeIndex.value + (key === 'ArrowDown' ? 1 : -1) + count) % count;
  }
  return { draft, activeIndex, suggestions, open, dismiss, pick, handleKey };
}

// 同一天可能有午、晚两场。按北京时间和剧目识别场次，避免官网调整列表顺序后选错。
const PLAN_KEY = 'akb48_theater_plan_v1';
const planKey = ev => [ev.date, ev.time, ev.title.normalize('NFKC').replace(/\s/g, '')].join('|');

function useWatchPlan({monthMap, storage}) {
  const available = new Map();
  for (const events of monthMap.values()) {
    for (const ev of events) available.set(planKey(ev), ev);
  }
  const selections = ref(new Map());
  const temporary = ref(!storage);
  try {
    const saved = JSON.parse(storage?.getItem(PLAN_KEY) || '[]');
    if (Array.isArray(saved)) {
      for (const item of saved) {
        if (typeof item?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date) ||
            typeof item.time !== 'string' || !/^(?:([01]\d|2[0-3]):[0-5]\d)?$/.test(item.time) ||
            typeof item.title !== 'string' || !item.title.trim()) continue;
        selections.value.set(planKey(item), { date:item.date, time:item.time, title:item.title });
      }
    }
  } catch { /* 损坏的计划不会影响日程加载 */ }
  function save() {
    try {
      storage.setItem(PLAN_KEY, JSON.stringify([...selections.value.values()]));
      temporary.value = false;
    } catch { temporary.value = true; }
  }
  function includes(ev) {
    return selections.value.has(planKey(ev));
  }
  function toggle({date, time, title}) {
    const entry = {date, time, title};
    const key = planKey(entry);
    if (!selections.value.delete(key)) selections.value.set(key, entry);
    save();
  }
  function clear() {
    selections.value.clear();
    save();
  }
  const entries = computed(() => [...selections.value].map(([key, item]) =>
    available.get(key) || {...item, missing:true, memberNames:[]}
  ).sort((a,b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99')
    || a.title.localeCompare(b.title, 'ja')));
  const days = computed(() => {
    const groups = new Map();
    for (const ev of entries.value) {
      if (!groups.has(ev.date)) groups.set(ev.date, []);
      groups.get(ev.date).push(ev);
    }
    return [...groups];
  });
  const count = computed(() => entries.value.length);
  const castCount = computed(() => new Set(entries.value.flatMap(ev => ev.memberNames)).size);
  const summary = computed(() => count.value + ' 场 · ' + days.value.length + ' 天 · ' +
    (castCount.value ? castCount.value + ' 位出演成员' : '暂无成员名单'));
  const missingText = '当前日程中未找到该场，请核对官网';
  const text = computed(() => {
    const lines = ['AKB48 剧场公演观看计划', summary.value + '（北京时间）'];
    for (const [date, shows] of days.value) {
      lines.push('', date + ' ' + weekday(date));
      for (const ev of shows) {
        lines.push((ev.time || '时间未定') + '  ' + ev.title);
        if (ev.missing) { lines.push(missingText); continue; }
        if (ev.subtitle && ev.subtitle !== ev.title) lines.push(ev.subtitle);
        if (ev.memberNames.length) lines.push('出演  ' + ev.memberNames.join('、'));
        else if (!ev.notice) lines.push('出演成员未公布');
        if (ev.notice) lines.push(ev.notice);
      }
    }
    return lines.join('\n');
  });
  return { includes, toggle, clear, days, count, summary, missingText, text, temporary };
}
