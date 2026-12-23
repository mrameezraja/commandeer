const $ = (id) => document.getElementById(id);

const THEME = {
  background: '#1A1917',
  foreground: '#F0EEE6',
  cursor: '#D97757',
  cursorAccent: '#1A1917',
  selectionBackground: '#6B4638',
  scrollbarSliderBackground: '#F0EEE624',
  scrollbarSliderHoverBackground: '#F0EEE640',
  scrollbarSliderActiveBackground: '#D97757',
  black: '#3D3B36',
  red: '#EE786C',
  green: '#A8C482',
  yellow: '#E8C484',
  blue: '#92B8DC',
  magenta: '#D0A4C8',
  cyan: '#88C4B4',
  white: '#DAD6C8',
  brightBlack: '#969184',
  brightRed: '#F0968A',
  brightGreen: '#BFD79C',
  brightYellow: '#F3D7A2',
  brightBlue: '#B0CEEA',
  brightMagenta: '#E0BEDA',
  brightCyan: '#A8D8CB',
  brightWhite: '#FAF9F5',
};

let repos = []; // [{ path, name, branch, changes, ahead, behind, error }]
let selected = null; // path of the repo on screen
const sessions = new Map(); // repo path -> session

// ---------- Sidebar ----------

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function statusLine(repo) {
  const line = element('span', 'status');
  if (repo.error) {
    line.append(element('span', 'problem', repo.error));
    line.title = repo.detail || repo.error;
    return line;
  }
  line.append(repo.branch);
  if (repo.changes) line.append(', ', element('span', 'changes', `${repo.changes} changed`));
  if (repo.ahead) line.append(`, ${repo.ahead} to push`);
  if (repo.behind) line.append(`, ${repo.behind} to pull`);
  line.title = line.textContent;
  return line;
}

function render() {
  // Rebuilding the list would cancel a drag. The drag renders when it ends.
  if (dragging) return;

  const active = document.activeElement;
  const focusedRepo = active?.closest('.repo')?.dataset.path;
  const focusedRemove = active?.classList.contains('remove');
  let focusNext = null;

  $('repos').replaceChildren(
    ...repos.map((repo) => {
      const item = element('li', 'repo');
      item.dataset.path = repo.path;
      item.draggable = true;
      item.classList.toggle('selected', repo.path === selected);
      item.classList.toggle('unread', Boolean(sessions.get(repo.path)?.unread));

      const open = element('button', 'open');
      open.type = 'button';
      if (repo.path === selected) open.setAttribute('aria-current', 'true');
      open.append(element('span', 'name', repo.name), statusLine(repo));
      open.addEventListener('click', () => select(repo.path));

      const remove = element('button', 'remove', '×');
      remove.type = 'button';
      remove.title = 'Remove from list';
      remove.setAttribute('aria-label', `Remove ${repo.name} from list`);
      remove.addEventListener('click', () => removeRepo(repo.path));

      item.append(open, remove);
      if (repo.path === focusedRepo) focusNext = focusedRemove ? remove : open;
      return item;
    }),
  );
  focusNext?.focus();

  const current = repos.find((repo) => repo.path === selected);
  $('header').hidden = !current;
  $('empty').hidden = Boolean(current);
  if (current) {
    $('title').textContent = current.name;
    $('path').textContent = current.path;
  } else if (repos.length) {
    $('empty-title').textContent = 'Pick a repository';
    $('empty-text').textContent = 'Its shell opens here, already in the right folder.';
  } else {
    $('empty-title').textContent = 'Add your first repository';
    $('empty-text').textContent =
      'Choose one or more Git folders. If you choose a folder that holds several repositories, they are all added.';
  }
}

let refreshing = null;
function refresh() {
  const startedAt = orderVersion;
  refreshing ??= window.api
    .listRepos()
    .then((list) => {
      if (startedAt !== orderVersion) return; // Fetched before a reorder.
      // Rebuilding the list for no reason could swallow a click in progress.
      if (JSON.stringify(list) === JSON.stringify(repos) && $('empty-title').textContent) return;
      repos = list;
      render();
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

// Use after the list itself changes: a refresh already running may be out of date.
async function refreshAgain() {
  if (refreshing) await refreshing;
  return refresh();
}

// ---------- Reordering ----------

let dragging = null; // the list item being dragged
let orderVersion = 0;

async function saveOrder(order) {
  orderVersion++;
  repos = order.map((path) => repos.find((repo) => repo.path === path));
  render();
  await window.api.reorderRepos(order);
  await refreshAgain();
}

function endDrag() {
  dragging?.classList.remove('dragging');
  dragging = null;
}

$('repos').addEventListener('dragstart', (event) => {
  dragging = event.target.closest('.repo');
  if (!dragging) return;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-repo', dragging.dataset.path);
  // Wait, so that the picture under the pointer is not faded too.
  requestAnimationFrame(() => dragging?.classList.add('dragging'));
});

// The item moves through the list as you drag, so you see where it will land.
$('repos').addEventListener('dragover', (event) => {
  if (!dragging) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const others = [...$('repos').children].filter((item) => item !== dragging);
  const next = others.find((item) => {
    const box = item.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2;
  });
  if (dragging.nextElementSibling !== (next || null)) $('repos').insertBefore(dragging, next || null);
});

$('repos').addEventListener('drop', (event) => {
  if (!dragging) return;
  event.preventDefault();
  const order = [...$('repos').children].map((item) => item.dataset.path);
  endDrag();
  saveOrder(order);
});

// Still dragging here means it was cancelled: put the item back.
$('repos').addEventListener('dragend', () => {
  if (!dragging) return;
  endDrag();
  render();
});

$('repos').addEventListener('keydown', (event) => {
  if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const order = repos.map((repo) => repo.path);
  const from = order.indexOf(event.target.closest('.repo')?.dataset.path);
  const to = from + (event.key === 'ArrowUp' ? -1 : 1);
  if (from < 0 || to < 0 || to >= order.length) return;
  order.splice(to, 0, ...order.splice(from, 1));
  saveOrder(order);
});

let noticeTimer;
function notify(text) {
  $('notice').textContent = text;
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($('notice').hidden = true), 8000);
}

async function addRepos() {
  const { added, notRepos } = await window.api.addRepos();
  if (notRepos.length) notify(`No Git repository found in ${notRepos.join(', ')}`);
  if (!added.length) return;
  await refreshAgain();
  select(added[0]);
}

async function removeRepo(repo) {
  if (!(await window.api.removeRepo(repo))) return;
  const session = sessions.get(repo);
  if (session) {
    sessions.delete(repo);
    session.term.dispose();
    session.host.remove();
  }
  if (selected === repo) selected = null;
  await refreshAgain();
}

// ---------- Shells ----------

function createSession(repo) {
  const host = element('div', 'terminal-host');
  $('terminals').append(host);

  const term = new Terminal({
    theme: THEME,
    fontFamily: '"Cascadia Mono", Consolas, monospace',
    fontSize: 14,
    fontWeight: 350,
    fontWeightBold: 600,
    lineHeight: 1.3,
    cursorBlink: true,
    cursorStyle: 'bar',
    cursorWidth: 2,
    scrollback: 10000,
    minimumContrastRatio: 4.5,
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(host);

  const session = { repo, host, term, fit, id: null, starting: false, unread: false };
  term.attachCustomKeyEventHandler((event) => handleKey(event, term));
  term.onData((data) => {
    if (session.id !== null) window.api.write(session.id, data);
    else if (data === '\r' && !session.starting) {
      // A new shell clears the screen, so move what is on it into the scrollback.
      term.write('\r\n'.repeat(term.rows), () => start(session));
    }
  });
  term.onResize(({ cols, rows }) => {
    if (session.id !== null) window.api.resize(session.id, cols, rows);
  });
  sessions.set(repo, session);
  return session;
}

// Returning false keeps the key away from the shell.
function handleKey(event, term) {
  if (event.type !== 'keydown' || !event.ctrlKey || event.altKey) return true;
  const key = event.key.toLowerCase();
  if (key === 'c' && (event.shiftKey || term.hasSelection())) {
    if (term.hasSelection()) window.api.copy(term.getSelection());
    term.clearSelection();
    event.preventDefault();
    return false;
  }
  if (key === 'v') return false; // The browser's own paste reaches xterm.
  if (/^[1-9]$/.test(key)) return false; // Switches repository, see below.
  return true;
}

// Output can arrive just before startShell() has returned the shell's id.
const earlyData = new Map();

async function start(session) {
  if (session.starting) return;
  session.starting = true;
  try {
    const { cols, rows } = session.term;
    const { id } = await window.api.startShell({ repo: session.repo, cols, rows });
    if (!sessions.has(session.repo)) return window.api.stopShell(id);
    session.id = id;
    for (const data of earlyData.get(id) || []) session.term.write(data);
    // The window may have been resized while the shell was starting.
    window.api.resize(id, session.term.cols, session.term.rows);
  } catch (err) {
    const reason = err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    session.term.write(`\x1b[31mCould not start a shell. ${reason}\x1b[0m\r\nPress Enter to try again.\r\n`);
  } finally {
    session.starting = false;
    earlyData.delete(session.id);
    if (![...sessions.values()].some((s) => s.starting)) earlyData.clear();
  }
}

async function restart(session) {
  if (session.starting) return;
  const id = session.id;
  session.id = null;
  if (id !== null) await window.api.stopShell(id);
  session.term.reset();
  await start(session);
  session.term.focus();
}

function select(repo) {
  if (!repos.some((r) => r.path === repo)) return;
  selected = repo;
  const isNew = !sessions.has(repo);
  const session = sessions.get(repo) || createSession(repo);
  session.unread = false;
  for (const other of sessions.values()) other.host.classList.toggle('away', other !== session);
  render(); // Shows the header, which changes the space left for the shell.
  session.fit.fit();
  if (isNew) start(session);
  session.term.focus();
}

const sessionById = (id) => [...sessions.values()].find((session) => session.id === id);

let settleTimer;
window.api.onData(({ id, data }) => {
  const session = sessionById(id);
  if (!session) {
    if ([...sessions.values()].some((s) => s.starting)) {
      earlyData.set(id, [...(earlyData.get(id) || []), data]);
    }
    return;
  }
  session.term.write(data);
  if (session.repo !== selected && !session.unread) {
    session.unread = true;
    render();
  }
  // Once output settles, a command has probably finished: update the branches.
  clearTimeout(settleTimer);
  settleTimer = setTimeout(refresh, 700);
});

window.api.onExit(({ id, exitCode }) => {
  const session = sessionById(id);
  if (!session) return;
  session.id = null;
  session.term.write(`\r\n\x1b[90mShell closed (exit code ${exitCode}). Press Enter to open a new one.\x1b[0m\r\n`);
});

// ---------- Wiring ----------

$('add').addEventListener('click', addRepos);
$('clear').addEventListener('click', () => {
  const session = sessions.get(selected);
  session?.term.clear();
  session?.term.focus();
});
$('restart').addEventListener('click', () => {
  const session = sessions.get(selected);
  if (session) restart(session);
});

window.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || event.altKey || event.shiftKey || !/^[1-9]$/.test(event.key)) return;
  const repo = repos[Number(event.key) - 1];
  if (repo) {
    event.preventDefault();
    select(repo.path);
  }
});

new ResizeObserver(() => sessions.get(selected)?.fit.fit()).observe($('terminals'));
window.addEventListener('focus', refresh);

refresh();
