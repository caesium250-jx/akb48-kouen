'use strict';

// 以票根为单位排版，所有场次共用一张画布。
const planPoster = (() => {
  const margin = 16, gap = 9, ticket = 568, stub = 105, inset = 14;
  const body = ticket - stub - inset * 2;
  const ink = '#24222e', violet = '#6844c1', muted = '#706982', paper = '#f5f2fd';
  const font = (size, weight = 400) =>
    weight + ' ' + size + 'px Arial, "PingFang SC", "Microsoft YaHei", sans-serif';

  function wrap(ctx, text, limit) {
    const lines = [];
    let line = '';
    for (const char of text.trim()) {
      if (char === '\n' || ctx.measureText(line + char).width > limit) {
        if (line) lines.push(line.trimEnd());
        line = '';
      }
      if (char !== '\n' && (line || char.trim())) line += char;
    }
    if (line) lines.push(line.trimEnd());
    return lines;
  }

  function rowsFor(ctx, ev, missingText) {
    const rows = [];
    function paragraph(value, kind, size, height, limit, weight = 400) {
      ctx.font = font(size, weight);
      for (const text of wrap(ctx, value, limit)) {
        rows.push({kind, height, font:ctx.font, text});
      }
    }
    paragraph(ev.title, 'title', 17, 24, body, 700);
    if (!ev.missing && ev.subtitle && ev.subtitle !== ev.title) {
      const title = rows.at(-1);
      const offset = ctx.measureText(title.text).width + 10;
      ctx.font = font(13, 600);
      if (offset + ctx.measureText(ev.subtitle).width + 14 <= body) {
        title.badge = ev.subtitle;
        title.offset = offset;
      } else {
        paragraph(ev.subtitle, 'badge', 13, 24, body - 14, 600);
      }
    }
    rows.push({kind:'space', height:4});
    if (ev.missing) {
      paragraph(missingText, 'notice', 14, 20, body);
    } else {
      ctx.font = font(14);
      const names = ev.memberNames;
      // 按每列最长姓名确定列宽，保留完整姓名和出演顺序。
      const widths = names.map(name => ctx.measureText(name).width);
      let best;
      for (let cols = 1; cols <= Math.min(names.length, 7); cols++) {
        const sizes = Array(cols).fill(0);
        widths.forEach((w, i) => { sizes[i % cols] = Math.max(sizes[i % cols], w); });
        const free = body - sizes.reduce((a,b) => a + b, 0);
        const lines = Math.ceil(names.length / cols);
        // 同样行数时优先选列数较少的方案，例如 8 人排成两行四列。
        if (cols === 1 || (free >= (cols - 1) * 9 && lines < best.lines)) {
          best = {cols, sizes, free, lines};
        }
      }
      if (best) {
        const {cols, sizes, free} = best;
        let x = 0;
        const offsets = sizes.map(w => {
          const left = x;
          x += w + Math.min(34, free / Math.max(1, cols - 1));
          return left;
        });
        for (let i = 0; i < names.length; i += cols) {
          rows.push({kind:'cast', height:20, font:ctx.font, names:names.slice(i, i + cols), offsets});
        }
      }
      if (!names.length && !ev.notice) paragraph('出演成员未公布', 'note', 14, 20, body);
      if (ev.notice) paragraph(ev.notice, 'notice', 13, 19, body);
    }
    return rows;
  }

  function layout(ctx, plan) {
    const cards = [];
    for (const [date, events] of plan.days) {
      for (const ev of events) {
        const rows = rowsFor(ctx, ev, plan.missingText);
        const content = rows.reduce((sum, row) => sum + row.height, 0);
        cards.push({date, time:ev.time || '未定', rows, content, height:Math.max(80, content + 18)});
      }
    }
    // 先尝试单列。长计划按从左到右、从上到下的顺序增加列数。
    let columns = 1, width, height, bannerScale;
    for (;;) {
      width = margin * 2 + columns * ticket + (columns - 1) * gap;
      bannerScale = Math.sqrt(width / 600);
      let y = Math.ceil(118 * bannerScale);
      for (let i = 0; i < cards.length; i += columns) {
        const row = cards.slice(i, i + columns);
        const h = Math.max(...row.map(c => c.height));
        row.forEach((card, col) => {
          card.x = margin + col * (ticket + gap);
          card.y = y;
          card.boxHeight = h;
        });
        y += h + gap;
      }
      height = y + Math.ceil(30 * bannerScale);
      if (height <= width * 2.45 || columns >= cards.length) break;
      columns++;
    }
    // 超长计划等比调整分辨率，避免超出移动浏览器的画布限制。
    const scale = Math.min(2.4, 8192 / Math.max(width, height), Math.sqrt(15000000 / (width * height)));
    return {cards, width, height, bannerScale, pixelWidth:Math.floor(width * scale), pixelHeight:Math.floor(height * scale)};
  }

  function draw(ctx, image, plan, updated, art, logo) {
    const {width, height, cards, bannerScale} = image;
    ctx.scale(ctx.canvas.width / width, ctx.canvas.height / height);
    ctx.textBaseline = 'middle';
    function text(value, x, y, face, color, max = width) {
      ctx.font = face;
      ctx.fillStyle = color;
      ctx.fillText(value, x, y, max);
    }
    function box(x, y, w, h, radius, color) {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius);
      else ctx.rect(x, y, w, h);
      ctx.fillStyle = color;
      ctx.fill();
    }
    function circle(x, y, r, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    box(0, 0, width, height, 0, paper);
    ctx.save();
    ctx.scale(bannerScale, bannerScale);
    const right = width / bannerScale;
    const wash = ctx.createLinearGradient(0, 0, 0, 118);
    wash.addColorStop(0, '#e3dafa');
    wash.addColorStop(1, paper);
    box(0, 0, right, 118, 0, wash);
    ctx.beginPath();
    ctx.moveTo(right - 340, 118);
    ctx.quadraticCurveTo(right - 180, 8, right, 18);
    ctx.lineWidth = 15;
    ctx.strokeStyle = '#ffffff56';
    ctx.stroke();
    if (art) ctx.drawImage(art, right - 264, 4, 254, 101);
    else text('✦  ✧  ✦', right - 182, 57, font(26), violet);
    if (logo) ctx.drawImage(logo, 20, 12, 23, 22);
    const brandX = logo ? 48 : 21;
    text('AKB48', brandX, 25, 'bold 17px Georgia,serif', ink);
    text('Theater', brandX + ctx.measureText('AKB48').width + 4, 25, 'italic bold 17px Georgia,serif', violet);
    text('公演', 20, 60, font(28, 700), ink);
    text('观看计划', 76, 60, font(28, 700), violet);
    text(plan.summary, 21, 96, font(14, 600), violet, 207);
    text('北京时间', 242, 96, font(13), muted);
    const footerY = height / bannerScale - 19;
    text('日程更新于 ' + updated + '   ·   以官网为准', 21, footerY, font(12), muted);
    ctx.textAlign = 'right';
    text('AKB48 THEATER', right - 21, footerY, font(11, 700), violet);
    ctx.restore();

    for (const card of cards) {
      const {date, time, x, y, boxHeight:h} = card;
      const mid = y + h / 2, left = x + stub + inset;
      box(x, y + 1.5, ticket, h, 13, '#e7e1f6');
      box(x, y, ticket, h, 13, '#ffffff');
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x + stub, y + 8);
      ctx.lineTo(x + stub, y + h - 8);
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#d5caef';
      ctx.stroke();
      for (const edge of [y, y + h]) circle(x + stub, edge, 5, paper);
      ctx.textAlign = 'center';
      const centerX = x + stub / 2;
      text(date.replaceAll('-', '.'), centerX, mid - 21, font(14, 700), ink);
      text(weekday(date), centerX, mid - 2, font(12), muted);
      text(time, centerX, mid + 20, font(20, 700), violet);
      ctx.restore();

      let top = mid - card.content / 2;
      for (const row of card.rows) {
        const center = top + row.height / 2;
        if (row.kind === 'title') text(row.text, left, center, row.font, ink, body);
        if (row.kind === 'badge' || row.badge) {
          const value = row.badge || row.text;
          const pos = left + (row.offset || 0);
          ctx.font = font(13, 600);
          box(pos, center - 10, ctx.measureText(value).width + 14, 20, 5, '#fff1d4');
          text(value, pos + 7, center, ctx.font, '#925909');
        }
        if (row.kind === 'cast') {
          row.names.forEach((name, i) => text(name, left + row.offsets[i], center, row.font, '#494659', body - row.offsets[i]));
        }
        if (row.kind === 'notice' || row.kind === 'note') {
          text(row.text, left, center, row.font, row.kind === 'notice' ? '#965518' : muted, body);
        }
        top += row.height;
      }
    }
  }

  async function render(image, plan, updated) {
    const canvas = document.createElement('canvas');
    canvas.width = image.pixelWidth;
    canvas.height = image.pixelHeight;
    const ctx = canvas.getContext('2d');
    // file:// 下浏览器可能限制本地 SVG 导出，保留无外部图像的排版。
    const asset = selector => {
      const img = document.querySelector(selector);
      return location.protocol !== 'file:' && img?.complete && img.naturalWidth ? img : null;
    };
    try {
      draw(ctx, image, plan, updated, asset('.hero-art'), asset('.tool-brand img'));
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw Error('PNG 编码失败');
      return blob;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  return {layout, render};
})();

function usePlanImage(plan, dialog) {
  const state = Vue.reactive({url:'', name:'', size:'', message:'', canShare:false, busy:false});
  let file, revision = 0;
  function reset() {
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = '';
    state.message = '';
    state.canShare = false;
    file = null;
    revision++;
    state.size = '';
    state.busy = false;
  }
  Vue.onUnmounted(reset);
  async function preview() {
    if (!plan.count || state.busy) return;
    reset();
    const request = revision;
    state.busy = true;
    if (!dialog.value.open) dialog.value.showModal();
    try {
      const image = planPoster.layout(document.createElement('canvas').getContext('2d'), plan);
      const blob = await planPoster.render(image, plan, SCHEDULE_META.updated);
      if (request !== revision) return;
      state.name = 'AKB48-观看计划-' + plan.days[0][0] + '.png';
      state.size = image.pixelWidth + ' × ' + image.pixelHeight;
      state.url = URL.createObjectURL(blob);
      if (navigator.share && navigator.canShare && typeof File === 'function') {
        file = new File([blob], state.name, {type:blob.type});
        state.canShare = navigator.canShare({files:[file]});
      }
    } catch {
      if (request === revision && !state.url) state.message = '图片生成失败，请重试或返回复制计划。';
    } finally {
      if (request === revision) state.busy = false;
    }
  }
  async function share() {
    const request = revision;
    try {
      await navigator.share({files:[file], title:'AKB48 公演观看计划'});
    } catch (error) {
      if (request === revision && error.name !== 'AbortError') state.message = '分享不可用，请先保存图片。';
    }
  }
  return {state, preview, share, reset};
}
