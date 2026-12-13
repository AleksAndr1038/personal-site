'use strict';

const $ = selector => document.querySelector(selector);

function configureMenu() {
  const button = $('.menu-toggle');
  const menu = $('#sections');

  function setOpen(open) {
    button.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('is-open', open);
  }

  button.hidden = false;
  button.addEventListener('click', () => setOpen(!menu.classList.contains('is-open')));
  menu.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.classList.contains('is-open')) {
      setOpen(false);
      button.focus();
    }
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.site-nav')) setOpen(false);
  });
}

function configureTyping() {
  const output = $('#typed');
  const phrases = [
    output.textContent,
    'Пишу на Haskell и Scala',
    'Разрабатываю на Python',
    'Играю в шахматы'
  ];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer;

  function type(index, count, deleting) {
    const phrase = phrases[index];
    output.textContent = phrase.slice(0, count);
    if (!deleting && count === phrase.length) {
      timer = setTimeout(type, 3400, index, count - 1, true);
    } else if (deleting && count === 0) {
      timer = setTimeout(type, 340, (index + 1) % phrases.length, 1, false);
    } else {
      timer = setTimeout(type, deleting ? 30 : 74, index, count + (deleting ? -1 : 1), deleting);
    }
  }

  function start() {
    clearTimeout(timer);
    if (reduced.matches || document.hidden) {
      output.textContent = phrases[0];
    } else {
      type(0, 1, false);
    }
  }

  reduced.addEventListener('change', start);
  document.addEventListener('visibilitychange', start);
  start();
}

// Only these local commands are accepted. Input is always rendered as text.
function configureTerminal() {
  const dialog = $('#terminal');
  if (typeof dialog.showModal !== 'function') return;

  const launcher = $('.terminal-launch');
  const log = $('.terminal-log');
  const input = $('#command');
  const shortcuts = $('.terminal-shortcuts');
  const touch = window.matchMedia('(pointer: coarse)');
  const history = [];
  let historyIndex = 0;
  let draft = '';

  const descriptions = {
    help: 'Список команд',
    whoami: 'Коротко обо мне',
    stack: 'Мой стек технологий',
    projects: 'Проект и репозиторий',
    links: 'Учёба, музыка, игры и шахматы',
    contacts: 'GitHub и Telegram',
    cd: 'Перейти к разделу, например cd stack',
    clear: 'Очистить экран',
    exit: 'Закрыть терминал'
  };
  const sections = ['about', 'stack', 'interests', 'projects', 'contacts'];
  const completions = Object.keys(descriptions).concat(sections.map(name => 'cd ' + name));

  function line(parent, message, className = '') {
    const row = document.createElement('div');
    row.className = className;
    row.textContent = message;
    parent.append(row);
    return row;
  }

  function field(parent, label, value) {
    const row = line(parent, '', 'term-field');
    line(row, label, 'term-key');
    line(row, value);
  }

  function link(parent, id, label) {
    const source = document.getElementById(id);
    const anchor = document.createElement('a');
    anchor.href = source.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = label;
    line(parent, '').append(anchor);
  }

  function showHelp(parent) {
    for (const [command, description] of Object.entries(descriptions)) {
      field(parent, command, description);
    }
  }

  function execute(raw) {
    const value = raw.trim();
    input.value = '';
    if (!touch.matches) input.focus({ preventScroll: true });
    if (!value) return;

    if (history.at(-1) !== value) history.push(value);
    if (history.length > 50) history.shift();
    historyIndex = history.length;
    draft = '';

    const normalized = value.toLowerCase().replace(/\s+/g, ' ');
    if (normalized === 'clear') {
      log.replaceChildren();
      return;
    }
    if (normalized === 'exit') {
      dialog.close();
      return;
    }
    if (normalized.startsWith('cd ') && sections.includes(normalized.slice(3))) {
      const section = document.getElementById(normalized.slice(3));
      dialog.close();
      const heading = section.querySelector('h2');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      location.hash = section.id;
      section.scrollIntoView();
      return;
    }

    const block = document.createElement('div');
    block.className = 'term-result';
    line(block, '~ $ ' + value, 'term-prompt');
    switch (normalized) {
      case 'help':
        showHelp(block);
        break;
      case 'whoami':
        line(block, $('figcaption').textContent);
        line(block, $('.lead-text').textContent);
        break;
      case 'stack':
        for (const row of document.querySelectorAll('.stack-row')) {
          const names = Array.from(row.querySelectorAll('.tech span'), item => item.textContent);
          field(block, row.querySelector('h3').textContent, names.join(', '));
        }
        break;
      case 'projects':
        line(block, $('.project-content h3').textContent);
        line(block, $('.project-content p').textContent);
        link(block, 'repository', 'Исходный код на GitHub');
        break;
      case 'links':
        link(block, 'university', 'СПбГУ');
        link(block, 'degree', 'Программная инженерия');
        link(block, 'department', 'Кафедра системного программирования');
        link(block, 'spotify', 'Мой плейлист в Spotify');
        link(block, 'steam', 'Открыть Steam');
        link(block, 'chess', 'Мой профиль на Chess.com');
        break;
      case 'contacts':
        link(block, 'github', 'GitHub · @AleksAndr1038');
        link(block, 'telegram', 'Telegram · @S0tka_100');
        break;
      default:
        if (normalized === 'cd' || normalized.startsWith('cd ')) {
          line(block, 'Набери cd и название раздела через пробел.');
          line(block, sections.join(' · '), 'term-key');
        } else {
          line(block, 'Неизвестная команда. Введи help, чтобы увидеть список.', 'term-notice');
        }
    }

    log.append(block);
    if (log.childElementCount > 50) log.firstElementChild.remove();
    log.scrollTop = Math.min(log.scrollHeight - log.clientHeight, block.offsetTop);
  }

  function open(fromKeyboard = false) {
    // On touchscreens leave the keyboard closed until the user taps the input.
    input.autofocus = fromKeyboard || !touch.matches;
    dialog.showModal();
    if (input.autofocus) input.focus({ preventScroll: true });
    log.scrollTop = log.childElementCount > 1 ? log.scrollHeight : 0;
  }

  input.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Tab' && !event.shiftKey && input.value.trim()) {
      const prefix = input.value.toLowerCase().trimStart();
      const matches = completions.filter(name => name.startsWith(prefix));
      if (matches.length === 1 && matches[0] !== prefix) {
        event.preventDefault();
        input.value = matches[0];
      }
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      if (historyIndex === history.length) draft = input.value;
      const next = historyIndex + (event.key === 'ArrowUp' ? -1 : 1);
      historyIndex = Math.max(0, Math.min(history.length, next));
      input.value = history[historyIndex] ?? draft;
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });

  $('.terminal-form').addEventListener('submit', event => {
    event.preventDefault();
    execute(input.value);
  });
  shortcuts.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) execute(button.textContent);
  });
  $('.terminal-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  launcher.addEventListener('click', () => open());
  document.addEventListener('keydown', event => {
    if (dialog.open || event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
        event.repeat || event.target.closest('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    open(true);
  });

  const welcome = line(log, '', 'term-result');
  line(welcome, 'Введи команду или выбери её внизу', 'term-welcome');
  showHelp(welcome);
  launcher.hidden = false;
}

configureMenu();
configureTerminal();
configureTyping();
