(() => {
  const storageKey = 'tablemate-session-v2';
  const { bank, formatAmount } = Ledger;
  const $ = id => document.getElementById(id);
  const graph = $('graph');
  const dialog = $('dialog');
  const graphNodes = $('nodes');
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const positions = new Map();
  const text = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);

  let state = load();
  let selectedId = bank.id;
  let selectedPayments = [];
  let drag = null;
  let dialogAction;
  let toastTimer;

  function load() {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) return JSON.parse(stored);
      const previous = localStorage.getItem('tablemate-session-v1');
      if (previous) return Ledger.migrate(JSON.parse(previous));
    } catch (error) {
      console.warn('Unable to read the saved game', error);
    }
    return Ledger.empty();
  }

  const activePlayers = () => state.players.filter(player => player.active !== false);
  const node = id => id === bank.id ? bank : state.players.find(player => player.id === id);
  const nodeName = id => text(node(id).name);
  const timestamp = () => new Date().toISOString();

  function announce(message) {
    const status = $('status');
    clearTimeout(toastTimer);
    status.textContent = message;
    status.classList.add('visible');
    toastTimer = setTimeout(() => status.classList.remove('visible'), 3000);
  }

  function save(message) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      message = 'This browser could not save the game. Export the ledger to keep a copy.';
    }
    render();
    if (message) announce(message);
  }

  function avatar(person) {
    const initials = person.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
    return person.id === bank.id
      ? '<span class="avatar bank-avatar" aria-hidden="true">♜</span>'
      : '<span class="avatar player-avatar" aria-hidden="true">' + text(initials) + '</span>';
  }

  function renderGraph(players, payments) {
    const count = players.length;
    const minWidth = count >= 7 ? Math.ceil(count * 86 / Math.PI) + 124 : 0;
    graph.style.setProperty('--graph-width', minWidth + 'px');
    graph.style.setProperty('--graph-height', Math.max(404, Math.ceil(count * 76 / Math.PI) + 75) + 'px');
    $('empty-table').hidden = count > 0;
    graphNodes.innerHTML = [bank, ...players].map(person =>
      '<button type="button" class="node" data-node="' + text(person.id) + '" aria-pressed="' + (person.id === selectedId) + '">' +
      avatar(person) + '<span class="node-name">' + text(person.name) + '</span></button>'
    ).join('');
    layoutGraph(payments);
  }

  function layoutGraph(payments = selectedPayments) {
    const buttons = Array.from(graphNodes.querySelectorAll('.node'));
    const width = graph.clientWidth;
    const height = graph.clientHeight;
    const radiusX = Math.min(width / 2 - 55, Math.max(width * .27, (buttons.length - 1) * 14));
    const radiusY = height / 2 - 58;
    positions.clear();
    buttons.forEach((button, index) => {
      const seats = buttons.length - 1;
      const angle = (index - 1) * (Math.PI * 2 / seats) - Math.PI / 2;
      const x = width / 2 + (index ? Math.cos(angle) * radiusX : 0);
      const y = height / 2 + (index ? Math.sin(angle) * radiusY : 0);
      positions.set(button.dataset.node, { x, y });
      button.style.left = x + 'px';
      button.style.top = y + 'px';
    });

    const edges = $('edges');
    edges.replaceChildren();
    for (const payment of payments) {
      const from = positions.get(payment.from);
      const to = positions.get(payment.to);
      if (!from || !to) continue;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 72) continue;
      const line = document.createElementNS(svgNamespace, 'line');
      setLine(line, from.x + dx * 32 / distance, from.y + dy * 32 / distance,
        to.x - dx * 36 / distance, to.y - dy * 36 / distance);
      line.setAttribute('marker-end', 'url(#debt-arrow)');
      edges.append(line);
    }
  }

  function setLine(line, x1, y1, x2, y2) {
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
  }

  function paymentRows(payments, id) {
    return '<ul class="payments">' + payments.map(({ from, to, amount }) => {
      const outgoing = from === id;
      return '<li><span>' + (outgoing ? 'Pays ' + nodeName(to) : 'Receives from ' + nodeName(from)) +
        '</span><strong>' + formatAmount(amount) + '</strong></li>';
    }).join('') + '</ul>';
  }

  function renderDetails() {
    const person = node(selectedId);
    const balance = Ledger.balances(state).get(person.id);
    const payments = Ledger.paymentsFor(selectedPayments, person.id);
    const canSettle = person.id !== bank.id && (person.active !== false || balance !== 0);
    $('node-details').innerHTML =
      '<div class="detail-person">' + avatar(person) + '<div><h3>' + text(person.name) + '</h3><p>' +
      (person.id === bank.id ? 'Table bank' : person.active === false ? 'Player left the table' : 'Active player') +
      '</p></div></div><div class="net-balance" data-balance="' + Math.sign(balance) + '"><span>' +
      (balance < 0 ? 'Total owed' : balance > 0 ? 'Total to receive' : 'Settled balance') +
      '</span><strong>' + formatAmount(balance) + ' <small>chips</small></strong></div>' +
      '<h4>Simplified payments</h4>' + (payments.length ? paymentRows(payments, person.id) :
        '<p class="detail-empty">No payments due.</p>') +
      (canSettle ? '<button class="button secondary settle-button" type="button" id="settle-player">' +
        (person.active === false ? 'Settle balance' : 'Settle up &amp; remove') + '</button>' : '');
    const departed = state.players.filter(player => player.active === false);
    $('departed-players').innerHTML = departed.length ? '<h4>Players who left</h4><ul>' + departed.map(person =>
      '<li><button type="button" data-departed="' + text(person.id) + '" aria-pressed="' + (person.id === selectedId) +
      '">' + text(person.name) + '</button></li>'
    ).join('') + '</ul>' : '';
  }

  function renderHistory() {
    const history = $('history');
    if (!state.entries.length) {
      history.innerHTML = '<p class="activity-empty">No activity yet.</p>';
      return;
    }
    const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    const latestSettlement = state.entries.findLastIndex(entry => entry.kind === 'settlement');
    history.innerHTML = '<ol class="history-list">' + state.entries.slice().reverse().map((entry, index) => {
      const isTransfer = entry.kind === 'transfer';
      const title = isTransfer ? nodeName(entry.from) + ' <span aria-hidden="true">→</span><span class="sr-only"> to </span> ' + nodeName(entry.to)
        : nodeName(entry.playerId) + ' settled up';
      const detail = isTransfer ? '' : ('<div class="history-payments">' + (entry.payments.length ?
        paymentRows(entry.payments, entry.playerId) : 'No payments were due.') + '</div>');
      const entryIndex = state.entries.length - index - 1;
      const canDelete = isTransfer && entryIndex > latestSettlement;
      const date = new Date(entry.createdAt);
      return '<li><div><strong>' + title + '</strong><time datetime="' + text(entry.createdAt) + '">' +
        (Number.isNaN(date.valueOf()) ? '' : timeFormat.format(date)) + '</time>' + detail +
        '</div><div class="history-amount">' + (isTransfer ? formatAmount(entry.amount) + ' chips' : '') +
        (canDelete ? '<button type="button" class="close-button" data-delete="' +
          entryIndex + '" aria-label="Delete transfer">×</button>' : '') + '</div></li>';
    }).join('') + '</ol>';
  }

  function render() {
    const players = activePlayers();
    selectedPayments = Ledger.simplify(Ledger.balances(state));
    $('game-title').textContent = state.title;
    $('player-count').textContent = players.length + (players.length === 1 ? ' active player' : ' active players');
    $('game-state').dataset.ended = state.ended;
    $('game-state').textContent = state.ended ? 'Game ended' : 'Game in progress';
    $('table-hint').textContent = state.ended ? 'Select a node to review its balance.' : 'Drag between nodes to transfer chips.';
    $('add-player').disabled = state.ended;
    $('open-transfer').disabled = state.ended || !players.length;
    $('end-game').disabled = state.ended;
    $('undo').disabled = !state.entries.length;
    renderGraph(players, selectedPayments);
    renderDetails();
    renderHistory();
  }

  function select(id) {
    selectedId = id;
    graphNodes.querySelectorAll('.node').forEach(button => {
      button.setAttribute('aria-pressed', button.dataset.node === id);
    });
    renderDetails();
  }

  function openDialog(title, body, button, action) {
    $('dialog-title').textContent = title;
    $('dialog-body').innerHTML = body;
    $('confirm-dialog').textContent = button;
    $('dialog-error').hidden = true;
    dialogAction = action;
    dialog.showModal();
  }

  function confirmAction(action) {
    return () => {
      action();
      return null;
    };
  }

  function openTransfer(from, to) {
    if (state.ended || !activePlayers().length) return;
    const options = [bank, ...activePlayers()].map(person =>
      '<option value="' + text(person.id) + '">' + text(person.name) + '</option>'
    ).join('');
    const specific = from !== undefined && to !== undefined;
    const direction = specific
      ? '<p class="transfer-route">' + nodeName(from) + ' <span aria-hidden="true">→</span><span class="sr-only"> to </span> ' + nodeName(to) + '</p>'
      : '<div class="route-inputs"><label>From<select name="from">' + options + '</select></label>' +
        '<label>To<select name="to">' + options + '</select></label></div>';
    openDialog('Transfer chips', direction + '<label>Amount in chips<input name="amount" inputmode="decimal" ' +
      'placeholder="0" required ' + (specific ? 'autofocus' : '') + '></label>', 'Record transfer', form => {
      const source = specific ? from : form.get('from');
      const destination = specific ? to : form.get('to');
      const amount = Ledger.parseAmount(form.get('amount').trim().replace(',', '.'));
      if (source === destination) return 'Choose two different nodes.';
      if (amount === null) return 'Enter a positive amount with up to two decimal places.';
      const totals = Ledger.balances(state);
      if (!Number.isSafeInteger(totals.get(source) + amount) || !Number.isSafeInteger(totals.get(destination) - amount)) {
        return 'This transfer would exceed the supported balance.';
      }
      state.entries.push({ kind: 'transfer', from: source, to: destination, amount, createdAt: timestamp() });
      selectedId = destination;
      save('Transfer recorded');
      return null;
    });
    if (!specific) $('dialog-form').elements.to.selectedIndex = 1;
  }

  graphNodes.addEventListener('click', event => {
    const button = event.target.closest('[data-node]');
    if (button) select(button.dataset.node);
  });
  graphNodes.addEventListener('pointerdown', event => {
    const button = event.target.closest('[data-node]');
    if (!button || state.ended || !event.isPrimary || event.button !== 0) return;
    drag = { id: button.dataset.node, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    button.setPointerCapture(event.pointerId);
  });
  graphNodes.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    drag.moved = true;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-node]');
    const targetId = target?.dataset.node;
    graphNodes.querySelectorAll('.node').forEach(button => {
      button.classList.toggle('drop-target', button.dataset.node === targetId && targetId !== drag.id);
    });
    const rect = graph.getBoundingClientRect();
    const from = positions.get(drag.id);
    const to = targetId && targetId !== drag.id ? positions.get(targetId) : null;
    const line = $('drag-line');
    setLine(line, from.x, from.y, to?.x ?? event.clientX - rect.left, to?.y ?? event.clientY - rect.top);
    line.setAttribute('visibility', 'visible');
  });

  function clearDrag() {
    drag = null;
    $('drag-line').setAttribute('visibility', 'hidden');
    graphNodes.querySelector('.drop-target')?.classList.remove('drop-target');
  }

  graphNodes.addEventListener('pointerup', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const { id, moved } = drag;
    clearDrag();
    if (!moved) return;
    // A canceled drag may produce no click, so clear the one-shot listener in the next task.
    const block = click => click.stopImmediatePropagation();
    graphNodes.addEventListener('click', block, { capture: true, once: true });
    setTimeout(() => graphNodes.removeEventListener('click', block, true), 0);
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-node]');
    if (target && target.dataset.node !== id) openTransfer(id, target.dataset.node);
  });
  graphNodes.addEventListener('pointercancel', clearDrag);
  graphNodes.addEventListener('lostpointercapture', clearDrag);
  new ResizeObserver(() => layoutGraph()).observe(graph);

  $('add-player').addEventListener('click', () => {
    openDialog('Add player', '<label>Player name<input name="name" maxlength="40" autocomplete="off" required autofocus></label>',
      'Add to table', form => {
        const name = form.get('name').trim();
        if (!name) return 'Enter a player name.';
        if ([bank, ...activePlayers()].some(person => person.name.toLowerCase() === name.toLowerCase())) {
          return 'That name is already at the table.';
        }
        const id = globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
        state.players.push({ id, name, active: true });
        selectedId = id;
        save(name + ' joined the table');
        return null;
      });
  });
  $('open-transfer').addEventListener('click', () => openTransfer());
  $('departed-players').addEventListener('click', event => {
    const button = event.target.closest('[data-departed]');
    if (button) {
      select(button.dataset.departed);
      Array.from($('departed-players').querySelectorAll('button')).find(item => item.dataset.departed === selectedId)?.focus();
    }
  });
  $('node-details').addEventListener('click', event => {
    if (event.target.id !== 'settle-player') return;
    const id = selectedId;
    const person = node(id);
    const payments = Ledger.paymentsFor(selectedPayments, id);
    const active = person.active !== false;
    const description = payments.length
      ? '<p>Confirm after these payments have been made.</p>' + paymentRows(payments, id)
      : '<p>There are no payments due. Confirm to remove this player from the table.</p>';
    openDialog('Settle up with ' + person.name, description, active ? 'Settle & remove' : 'Confirm settlement',
      confirmAction(() => {
        Ledger.settle(state, id, timestamp());
        selectedId = bank.id;
        save(active ? person.name + ' left the table' : 'Settlement recorded');
      }));
  });
  $('undo').addEventListener('click', () => {
    if (!state.entries.length) return;
    const latest = state.entries.at(-1);
    Ledger.undo(state);
    if (latest.kind === 'settlement') selectedId = latest.playerId;
    save('Last entry undone');
  });
  $('history').addEventListener('click', event => {
    const button = event.target.closest('[data-delete]');
    if (!button) return;
    const index = Number(button.dataset.delete);
    openDialog('Delete transfer', '<p>Delete this chip transfer and recalculate balances?</p>', 'Delete transfer',
      confirmAction(() => {
        state.entries.splice(index, 1);
        save('Transfer deleted');
      }));
  });

  function closeMenu() {
    $('session-menu').open = false;
  }

  $('rename-game').addEventListener('click', () => {
    closeMenu();
    openDialog('Rename game', '<label>Game name<input name="title" maxlength="70" required autofocus value="' +
      text(state.title) + '"></label>', 'Save name', form => {
      const title = form.get('title').trim();
      if (!title) return 'Enter a game name.';
      state.title = title;
      save('Game renamed');
      return null;
    });
  });
  $('end-game').addEventListener('click', () => {
    closeMenu();
    openDialog('End game', '<p>Stop recording new chip transfers and review the final balances.</p>', 'End game',
      confirmAction(() => {
        state.ended = true;
        save('Game ended');
      }));
  });
  $('new-game').addEventListener('click', () => {
    closeMenu();
    openDialog('Start a new game?', '<p>This will replace the current game. Export the ledger first if you want a copy.</p>',
      'Start new game', confirmAction(() => {
        state = Ledger.empty();
        selectedId = bank.id;
        save('New game started');
      }));
  });
  $('export-game').addEventListener('click', () => {
    closeMenu();
    const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'tablemate-' + timestamp().slice(0, 10) + '.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Ledger exported');
  });
  $('close-dialog').addEventListener('click', () => dialog.close());
  $('cancel-dialog').addEventListener('click', () => dialog.close());
  $('dialog-form').addEventListener('submit', event => {
    event.preventDefault();
    const error = dialogAction(new FormData(event.currentTarget));
    if (!error) {
      dialog.close();
      return;
    }
    $('dialog-error').textContent = error;
    $('dialog-error').hidden = false;
  });

  render();
})();
