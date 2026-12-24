'use strict';

const app = Vue.createApp({
  setup() {
    const today = ref(beijingToday());
    const stale = computed(() => Date.parse(today.value) - Date.parse(SCHEDULE_META.updated) > 2 * 86400000);
    const store = useDataStore();
    const cal = useCalendar(store, today);
    const plan = Vue.reactive(useWatchPlan(store));
    const planDialog = ref(null);
    const posterDialog = ref(null);
    const {state:poster, preview:previewPoster, share:sharePoster, reset:resetPoster} = usePlanImage(plan, posterDialog);
    const confirmClear = ref(false);
    const copyStatus = ref('');
    const copyField = ref(null);
    function resetPlanActions() {
      confirmClear.value = false;
      copyStatus.value = '';
    }
    Vue.watch(() => plan.count, resetPlanActions, { flush: 'sync' });
    async function copyPlan() {
      const content = plan.text;
      try {
        await navigator.clipboard.writeText(content);
        if (content === plan.text) copyStatus.value = 'copied';
      } catch {
        if (content !== plan.text) return;
        copyStatus.value = 'manual';
        await Vue.nextTick();
        copyField.value?.select();
      }
    }
    const filter = useFilter(store, cal, today);
    const mobile = window.matchMedia('(max-width: 800px)');
    const calendarOpen = ref(!mobile.matches);
    const memberPanelOpen = ref(!mobile.matches);
    const compact = ref(false);
    const layoutKey = 'akb48_compact';
    try { compact.value = window.localStorage.getItem(layoutKey) === '1'; } catch { /* 无持久存储 */ }
    function toggleCompact() {
      compact.value = !compact.value;
      try { window.localStorage.setItem(layoutKey, compact.value ? '1' : '0'); } catch { /* 本次浏览有效 */ }
    }
    const query = ref('');
    const results = ref(null);
    // 在长列表中切换筛选时，确保第一条匹配结果不会停在视口上方。
    Vue.watch([cal.period, cal.selectedDate, filter.mode, filter.logic, filter.selectedShow, filter.selectedMembers], () => {
      if (results.value?.getBoundingClientRect().top < 0) results.value.scrollIntoView({ block: 'start' });
    }, { deep: true, flush: 'post' });
    const detail = ref(null);
    const dialog = ref(null);
    const picker = ref(null);
    const stats = computed(() => store.counts(cal.year.value, today.value));
    const roster = computed(() => store.membersForYear(cal.year.value));
    Vue.watch(roster, names => {
      for (const name of filter.selectedMembers.value) {
        if (!names.includes(name)) filter.selectedMembers.value.delete(name);
      }
    });
    const sortedRoster = computed(() => [...roster.value].sort((a, b) =>
      (stats.value[b] || 0) - (stats.value[a] || 0) || a.localeCompare(b, 'ja')));
    const members = computed(() => [...searchMembers(sortedRoster.value, query.value)]);
    const quick = Vue.reactive(useMemberPicker(sortedRoster, filter.selectedMembers));
    const suggestionList = ref(null);
    Vue.watch(() => [quick.activeIndex, quick.suggestions], () => {
      const list = suggestionList.value;
      const option = list?.children[quick.activeIndex];
      if (!option) return;
      if (!quick.activeIndex) list.scrollTop = 0;
      else if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
      else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
      }
    }, { flush: 'post' });
    function memberHint(name) {
      const profile = memberIndex.get(name);
      if (!profile) return '';
      return [profile.zh !== name ? profile.zh : '', profile.nick, profile.nickLatin].filter(Boolean).join(' · ');
    }
    function selectFromRoster(name) {
      filter.toggleMember(name);
      query.value = '';
    }
    function viewResults() {
      filter.showMonth();
      memberPanelOpen.value = false;
      Vue.nextTick(() => results.value?.scrollIntoView({ block: 'start' }));
    }
    const modes = [['all', '全部'], ['future', '今日起'], ['special', '特别公演']];
    function showDetail(ev) {
      detail.value = ev;
      Vue.nextTick(() => dialog.value.showModal());
    }
    function clearFilters() {
      cal.selectedDate.value = null;
      filter.setMode('all');
      filter.logic.value = 'and';
      filter.selectedMembers.value.clear();
      query.value = '';
      quick.dismiss();
      filter.selectedShow.value = '';
    }
    function goToday() {
      cal.period.value = today.value.slice(0, 7);
      cal.selectedDate.value = today.value;
      filter.mode.value = 'all';
    }
    function jump(month) {
      if (!month) return;
      cal.period.value = month;
      cal.selectedDate.value = null;
      if (filter.mode.value === 'future' && month < today.value.slice(0, 7)) filter.setMode('all');
      picker.value?.close();
    }
    function shift(step) {
      cal.shiftMonth(step);
      if (filter.mode.value === 'future' && cal.period.value < today.value.slice(0, 7)) filter.setMode('all');
    }
    function chooseDate(date) {
      if (date < today.value && filter.mode.value === 'future') filter.mode.value = 'all';
      cal.selectDate(date);
    }
    const updateDay = () => { today.value = beijingToday(); };
    const timer = setInterval(updateDay, 30000);
    document.addEventListener('visibilitychange', updateDay);
    Vue.onUnmounted(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', updateDay);
    });
    return {
      posterDialog, poster, previewPoster, sharePoster, resetPoster,
      plan, planDialog, planKey, confirmClear, copyStatus, copyField, copyPlan, resetPlanActions,
      ...cal, ...filter, today, goToday, jump, shift, chooseDate, clearFilters, modes, members, stats,
      quick, suggestionList, memberHint, selectFromRoster, viewResults, results, compact, toggleCompact, memberPanelOpen, calendarOpen, query, detail, dialog, picker, showDetail,
      stale,
      updated: [SCHEDULE_META.updated, SCHEDULE_META.updatedTime].filter(Boolean).join(' '),
      available: store.months.slice().reverse(), weekday, shortDate,
      fullDate: ds => ds.slice(0, 4) + '年' + shortDate(ds),
      monthLabel: month => month.slice(0, 4) + '年' + Number(month.slice(5)) + '月'
    };
  }
});
app.mount('#app');
