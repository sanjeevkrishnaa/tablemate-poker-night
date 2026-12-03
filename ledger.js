const Ledger = (() => {
  const bank = { id: 'bank', name: 'Bank' };
  const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const gameDate = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });
  const gameHour = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' });

  function defaultTitle(date = new Date()) {
    const hour = Number(gameHour.format(date));
    let timeOfDay = 'Late Night';
    if (hour >= 5 && hour < 12) timeOfDay = 'Morning';
    else if (hour >= 12 && hour < 17) timeOfDay = 'Afternoon';
    else if (hour >= 17 && hour < 22) timeOfDay = 'Evening';
    return gameDate.format(date) + ' ' + timeOfDay;
  }

  function empty() {
    return { version: 2, title: 'Tonight’s game', ended: false, players: [], entries: [] };
  }

  function migrate(previous) {
    const state = empty();
    state.title = previous.title || state.title;
    state.ended = Boolean(previous.ended);
    state.players = previous.players;
    const ids = new Set([bank.id, ...state.players.map(player => player.id)]);
    for (const buyin of previous.buyins) {
      const amount = Math.round(Number(buyin.amount) * 100);
      const source = buyin.sourceId || bank.id;
      const from = buyin.cashout ? buyin.playerId : source;
      const to = buyin.cashout ? bank.id : buyin.playerId;
      if (amount > 0 && Number.isSafeInteger(amount) && from !== to && ids.has(from) && ids.has(to)) {
        state.entries.push({ kind: 'transfer', from, to, amount, createdAt: buyin.createdAt });
      }
    }
    return state;
  }

  function balances(state) {
    const totals = new Map([bank, ...state.players].map(node => [node.id, 0]));
    for (const entry of state.entries) {
      const movements = entry.kind === 'settlement' ? entry.payments : [entry];
      for (const { from, to, amount } of movements) {
        totals.set(from, totals.get(from) + amount);
        totals.set(to, totals.get(to) - amount);
      }
    }
    return totals;
  }

  function simplify(totals) {
    const debtors = [];
    const creditors = [];
    for (const [id, balance] of totals) {
      if (balance < 0) debtors.push({ id, remaining: -balance });
      if (balance > 0) creditors.push({ id, remaining: balance });
    }
    const largestFirst = (a, b) => b.remaining - a.remaining;
    debtors.sort(largestFirst);
    creditors.sort(largestFirst);

    const payments = [];
    let debtorIndex = 0;
    let creditorIndex = 0;
    while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
      const debtor = debtors[debtorIndex];
      const creditor = creditors[creditorIndex];
      const amount = Math.min(debtor.remaining, creditor.remaining);
      payments.push({ from: debtor.id, to: creditor.id, amount });
      debtor.remaining -= amount;
      creditor.remaining -= amount;
      if (!debtor.remaining) debtorIndex += 1;
      if (!creditor.remaining) creditorIndex += 1;
    }
    return payments;
  }

  function paymentsFor(payments, id) {
    return payments.filter(payment => payment.from === id || payment.to === id);
  }

  function settle(state, id, createdAt) {
    const player = state.players.find(person => person.id === id);
    const payments = paymentsFor(simplify(balances(state)), id);
    state.entries.push({ kind: 'settlement', playerId: id, wasActive: player.active !== false, payments, createdAt });
    player.active = false;
  }

  function undo(state) {
    const entry = state.entries.pop();
    if (entry?.kind === 'settlement') {
      state.players.find(player => player.id === entry.playerId).active = entry.wasActive;
    }
  }

  function parseAmount(input) {
    if (!/^(?:[0-9]+(?:\.[0-9]{1,2})?|\.[0-9]{1,2})$/.test(input)) return null;
    const [whole, fraction = ''] = input.split('.');
    const amount = Number(whole + fraction.padEnd(2, '0'));
    return amount > 0 && Number.isSafeInteger(amount) ? amount : null;
  }

  function formatAmount(amount) {
    return numberFormat.format(Math.abs(amount) / 100);
  }

  return { bank, defaultTitle, empty, migrate, balances, simplify, paymentsFor, settle, undo, parseAmount, formatAmount };
})();
