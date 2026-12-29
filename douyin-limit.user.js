// ==UserScript==
// @name         抖音每日限时
// @namespace    local.douyin.daily-limit
// @version      1.2.1
// @description  前台浏览时计时，每日额度用完后暂停播放并遮挡页面，本地零点恢复。
// @sandbox      DOM
// @match        *://*.douyin.com/*
// @match        *://douyin.com/*
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';
  // @noframes 限定顶层页面，避免不同脚本沙箱的 window 代理比较失败。
  const MINUTE = 60000;
  const usageKey = 'daily-usage-v1';
  const limitKey = 'daily-minutes';
  const lockKey = 'daily-locked-date';
  const day = t => {
    const d = new Date(t);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
  };
  const foreground = () => !document.hidden && document.hasFocus();
  const limit = () => GM_getValue(limitKey, 30);
  let previous = Date.now();
  let active = foreground();
  let blocked = false;
  let host, button, summary, panel, input;
  let firstVisit = GM_getValue(limitKey, null) == null;

  function configure() {
    update();
    if (blocked || !host?.isConnected) return;
    panel.hidden = false;
    input.value = String(limit());
    input.focus();
    input.select();
  }

  function mount() {
    host = document.createElement('div');
    host.id = 'douyin-daily-limit';
    const root = host.attachShadow({mode:'open'});
    function add(parent, tag, text = '') {
      const node = document.createElement(tag);
      node.textContent = text;
      parent.append(node);
      return node;
    }
    add(root, 'style', `
      :host { all:initial!important; position:fixed!important; z-index:2147483647!important;
        inset:80px 18px auto auto!important; display:block!important; pointer-events:auto!important;
        font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif!important; color:#fafafa!important }
      button, input { font:inherit; border:1px solid #ffffff40; border-radius:10px;
        background:#272b37; color:white; padding:7px 13px }
      button { cursor:pointer }
      button:hover { background:#41475a }
      #timer { float:right; background:#16272e; border:1px solid #7ce5cd;
        color:#97f7df; box-shadow:0 3px 16px #0005; font-variant-numeric:tabular-nums }
      form { clear:both; position:relative; top:8px; padding:18px; border-radius:14px;
        width:min(265px,75vw); background:#202430; border:1px solid #ffffff33; box-shadow:0 6px 24px #0006 }
      input { width:80px; margin:12px 6px; background:#12151e }
      p { color:#c5cfdd; margin:6px 0 14px }
      button[type=submit] { background:#85ead2; color:#10231f; margin-right:10px }
      section { display:none }
      :host([locked]) { inset:0!important; background:#11141d!important;
        display:grid!important; place-items:center!important; text-align:center!important }
      :host([locked]) section { display:block; padding:24px }
      :host([locked]) #timer, :host([locked]) form { display:none!important }
      h1 { font-size:clamp(24px,4vw,38px); margin:12px 0 }
    `);
    button = add(root,'button');
    button.id = 'timer';
    button.onclick = () => { if (panel.hidden) configure(); else panel.hidden = true; };
    const section = add(root,'section');
    add(section,'h1','今天就看到这里吧');
    summary = add(section,'p');
    add(section,'p','明天 00:00 自动恢复访问');
    panel = add(root,'form');
    panel.hidden = true;
    add(panel,'strong','设置每日使用时间');
    const label = add(panel,'div','每天');
    input = add(label,'input');
    Object.assign(input,{type:'number',min:'1',max:'1440',step:'1',required:true});
    input.setAttribute('aria-label','每天使用分钟数');
    add(label,'span','分钟');
    add(panel,'p','保存后立即生效，保留今天已用的时间。');
    add(panel,'button','保存').type = 'submit';
    const cancel = add(panel,'button','关闭');
    cancel.type = 'button';
    cancel.onclick = () => { panel.hidden = true; };
    panel.onsubmit = e => {
      e.preventDefault();
      // 先按原额度结算到点击时刻，防止在最后一次计时回调前延长额度。
      update();
      if (blocked || panel.hidden || e.currentTarget !== panel) return;
      const minutes = input.valueAsNumber;
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
      GM_setValue(limitKey, minutes);
      panel.hidden = true;
      update();
    };
    for (const name of ['click','keydown','keyup','pointerdown','wheel']) {
      host.addEventListener(name, e => e.stopPropagation());
    }
    document.documentElement.append(host);
    if (firstVisit && !blocked) {
      firstVisit = false;
      input.value = String(limit());
      panel.hidden = false;
    }
  }
  function pauseMedia() {
    document.querySelectorAll('video,audio').forEach(el => {
      if (!el.paused) el.pause();
    });
  }
  document.addEventListener('play', e => {
    if (blocked && e.target instanceof HTMLMediaElement) e.target.pause();
  }, true);
  for (const type of ['keydown','keyup','keypress','click','wheel','touchmove']) {
    window.addEventListener(type, e => {
      if (!blocked) return;
      e.stopImmediatePropagation();
      if (type === 'wheel' || type === 'touchmove') e.preventDefault();
    }, {capture:true, passive:false});
  }

  const curtain = document.createElement('style');
  curtain.textContent = 'html > body { display:none!important } html { background:#11141d!important; overflow:hidden!important }';
  function render(remaining, minutes) {
    if (!document.documentElement) return;
    if (!host?.isConnected) mount();
    host.toggleAttribute('locked', blocked);
    panel.inert = blocked;
    button.disabled = blocked;
    if (blocked) {
      panel.hidden = true;
      input.value = '';
      if (!curtain.isConnected) document.documentElement.append(curtain);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
      pauseMedia();
      summary.textContent = '今日 ' + minutes + ' 分钟的浏览额度已用完。';
    } else {
      curtain.remove();
      const seconds = Math.ceil(remaining / 1000);
      button.textContent = '剩余 ' + Math.floor(seconds / 60) + ':' +
        String(seconds % 60).padStart(2, '0') + '  ·  设置时间';
    }
  }

  function update() {
    const now = Date.now();
    const today = day(now);
    const minutes = limit();
    const record = GM_getValue(usageKey, null);
    let used = record?.day === today ? record.used : 0;
    // 仅结算上一个有焦点的区间。多个窗口切换时跳过已经记录的部分。
    if (active && !blocked && now > previous && now - previous < 5000) {
      const midnight = new Date(now).setHours(0,0,0,0);
      const last = record?.day === today && record.end <= now ? record.end : 0;
      const elapsed = now - Math.max(previous, midnight, last);
      if (elapsed > 0) {
        used += elapsed;
        GM_setValue(usageKey, {day:today, used, end:now});
      }
    }
    previous = now;
    const lockedToday = GM_getValue(lockKey, null) === today;
    blocked = lockedToday || used >= minutes * MINUTE;
    if (blocked && !lockedToday) GM_setValue(lockKey, today);
    active = foreground();
    render(minutes * MINUTE - used, minutes);
  }
  for (const event of ['focus','blur','pageshow']) window.addEventListener(event, update);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pagehide', () => { update(); active = false; });
  window.addEventListener('keydown', e => {
    if (e.altKey && e.shiftKey && e.code === 'KeyD') {
      e.preventDefault();
      configure();
    }
  }, true);
  setInterval(update, 1000);
  document.addEventListener('DOMContentLoaded', update, {once:true});
  update();
  if (!document.documentElement) {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      update();
    });
    observer.observe(document, {childList:true});
  }
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('设置每日时长（分钟）', configure);
  }
})();


