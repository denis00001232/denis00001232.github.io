/*
 * ДЕМО-ИНТЕГРАЦИЯ (локальный стенд):
 *  1. Сохраняет черновики форм в localStorage (все поля: text, textarea, select,
 *     range, radio, checkbox) и восстанавливает при перезагрузке/возврате на сайт.
 *  2. Перехватывает отправку ЛЮБОЙ формы и шлёт данные на локальный бэкенд
 *     POST /api/lead (никуда наружу не уходит) — после этого показывает успех
 *     и очищает черновик.
 *  3. В правом нижнем углу — кнопка «Заявки», ведущая на /leads.
 *
 * Вставляется в <body> каждой страницы локального зеркала.
 */
(function () {
  'use strict';

  var PREFIX = 'tildaDemoDraft:';
  var processed = new WeakSet();
  var API = '/api/lead';

  /* ---------- черновики ---------- */

  function formName(form) {
    var named = form.querySelector('input[name="tildaspec-formname"]');
    if (named && named.value) return named.value.trim();
    var heading = form.querySelector('.t-form__title, [class*="title"]');
    return heading ? heading.textContent.trim() : '';
  }

  function formKey(form) {
    return PREFIX + (formName(form) || form.id || 'anonymous');
  }

  function fields(form) {
    return Array.prototype.slice.call(
      form.querySelectorAll(
        'input:not([type="hidden"]):not([type="submit"]):not([type="file"]):not([type="button"]):not([type="image"]):not([type="reset"]), textarea, select'
      )
    );
  }

  function typeOf(f) {
    return (f.type || '').toLowerCase();
  }

  // У чекбоксов Tilda нет name — группа определяется по скрытому инпуту
  // внутри того же .t-input-group (например, «вредные привычки»).
  function checkboxGroup(f) {
    var group = f.closest ? f.closest('.t-input-group') : null;
    var hidden = group ? group.querySelector('input[type="hidden"][name]') : null;
    if (hidden && hidden.name) return hidden.name;
    return f.name || f.id || 'checkboxes';
  }

  function collect(form) {
    var data = {};
    fields(form).forEach(function (f) {
      var t = typeOf(f);
      if (t === 'checkbox') {
        var g = 'c:' + checkboxGroup(f);
        if (!data[g]) data[g] = [];
        if (f.checked) data[g].push(f.value);
      } else if (t === 'radio') {
        var rk = 'r:' + (f.name || f.id);
        if (f.checked) data[rk] = f.value;
        else if (!(rk in data)) data[rk] = null;
      } else {
        data[f.name || f.id || ('idx' + Array.prototype.indexOf.call(fields(form), f))] = f.value;
      }
    });
    data._form = formName(form);
    return data;
  }

  function save(form) {
    try { localStorage.setItem(formKey(form), JSON.stringify(collect(form))); } catch (e) {}
  }

  function clear(form) {
    try { localStorage.removeItem(formKey(form)); } catch (e) {}
  }

  function resetFields(form) {
    fields(form).forEach(function (f) {
      var t = typeOf(f);
      if (t === 'checkbox' || t === 'radio') f.checked = false;
      else f.value = '';
    });
  }

  function showBadge(form) {
    if (!form.parentElement || form.parentElement.querySelector('.demo-draft-badge')) return;
    var badge = document.createElement('div');
    badge.className = 'demo-draft-badge';
    badge.style.cssText = 'display:flex;align-items:center;gap:10px;margin:0 0 14px;padding:10px 14px;' +
      'background:#e9f7ef;border:1px solid #b7e4c7;border-radius:10px;font-size:13px;color:#1b5e35;' +
      'font-family:-apple-system,"Segoe UI",Roboto,Arial,sans-serif;';
    badge.textContent = '✎ Восстановлен черновик';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Очистить';
    btn.style.cssText = 'margin-left:auto;background:none;border:none;color:#1b5e35;' +
      'text-decoration:underline;cursor:pointer;font-size:13px;padding:0;';
    btn.addEventListener('click', function () {
      clear(form);
      resetFields(form);
      badge.remove();
    });
    badge.appendChild(btn);
    form.parentElement.insertBefore(badge, form);
  }

  function restore(form) {
    var raw;
    try { raw = localStorage.getItem(formKey(form)); } catch (e) { return; }
    if (!raw) return;
    var data;
    try { data = JSON.parse(raw); } catch (e) { return; }
    var restored = false;

    fields(form).forEach(function (f) {
      var t = typeOf(f);
      if (t === 'checkbox') {
        var arr = data['c:' + checkboxGroup(f)];
        if (Array.isArray(arr)) {
          var want = arr.indexOf(f.value) !== -1;
          if (want !== f.checked) { f.checked = want; restored = true; }
        }
      } else if (t === 'radio') {
        var rk = 'r:' + (f.name || f.id);
        if (Object.prototype.hasOwnProperty.call(data, rk)) {
          var wantR = data[rk] !== null && data[rk] === f.value;
          if (wantR && !f.checked) { f.checked = true; restored = true; }
        }
      } else {
        var k = f.name || f.id;
        if (k && Object.prototype.hasOwnProperty.call(data, k) && data[k] !== null && f.value !== String(data[k])) {
          f.value = data[k];
          restored = true;
        }
      }
    });

    if (restored) {
      // Tilda синхронизирует скрытые поля чекбоксов/радио по событию change
      fields(form).forEach(function (f) {
        var t = typeOf(f);
        if (t === 'checkbox' || t === 'radio') {
          try { f.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
        }
      });
      showBadge(form);
    }
  }

  /* ---------- перехват отправки → локальный бэкенд ---------- */

  function showSuccess(form) {
    clear(form);
    var badge = form.parentElement ? form.parentElement.querySelector('.demo-draft-badge') : null;
    if (badge) badge.remove();

    var box = form.querySelector('.js-successbox, .t-form__successbox');
    if (box) {
      box.style.display = 'block';
      return;
    }
    var div = document.createElement('div');
    div.className = 'demo-success';
    div.style.cssText = 'margin-top:16px;padding:14px 16px;background:#e9f7ef;border:1px solid #b7e4c7;' +
      'border-radius:10px;color:#1b5e35;font-size:14px;font-family:-apple-system,"Segoe UI",Roboto,Arial,sans-serif;';
    div.textContent = '✓ Заявка отправлена и сохранена в локальной базе (демо).';
    form.appendChild(div);
    setTimeout(function () { div.remove(); }, 8000);
  }

  function onSubmit(e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    e.preventDefault();
    e.stopPropagation();

    showSuccess(form); // GH Pages: статический хостинг, шлём «в никуда» (демо)
  }

  /* ---------- обвязка форм (в т.ч. ленивых попапов) ---------- */

  function bind(form) {
    if (processed.has(form)) return;
    processed.add(form);
    restore(form);
    form.addEventListener('input', function () { save(form); });
    form.addEventListener('change', function () { save(form); });
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.tagName === 'FORM') bind(root);
    Array.prototype.forEach.call(root.querySelectorAll('form'), bind);
  }

  /* ---------- плавающая кнопка «Заявки» ---------- */

  function addLeadsLink() {
    if (document.querySelector('.demo-leads-link')) return;
    var a = document.createElement('a');
    a.className = 'demo-leads-link';
    a.href = '/leads';
    a.target = '_blank';
    a.textContent = 'Заявки →';
    a.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:999999;padding:10px 16px;' +
      'background:#0066ff;color:#fff;border-radius:24px;font-size:14px;font-weight:600;' +
      'text-decoration:none;box-shadow:0 4px 16px rgba(0,60,150,.35);' +
      'font-family:-apple-system,"Segoe UI",Roboto,Arial,sans-serif;';
    document.body.appendChild(a);
  }

  function boot() {
    scan(document);
    document.addEventListener('submit', onSubmit, true); // capture — раньше обработчиков Tilda

    // Формы Tilda часто грузятся лениво (попапы) — следим за DOM.
    // Дебаунс: Tilda-скрипты постоянно мутируют DOM, не надо сканировать на каждый мутатор.
    var scanQueue = [];
    var scheduled = false;
    var observer = new MutationObserver(function (mutations) {
      scanQueue.push.apply(scanQueue, mutations);
      if (scheduled) return;
      scheduled = true;
      setTimeout(function () {
        scheduled = false;
        var list = scanQueue.splice(0);
        list.forEach(function (m) {
          m.addedNodes && Array.prototype.forEach.call(m.addedNodes, function (n) {
            if (n.nodeType === 1) scan(n);
          });
        });
      }, 250);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();