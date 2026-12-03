const Ledger = (() => {
  const bank = { id: 'bank', name: 'Bank' };
  const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const rupeeFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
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
    return {
      version: 2, title: 'Tonight’s game', ended: false, players: [], entries: [],
      defaultBuyIn: null, chipsPerRupee: null,
    };
  }

  function carryPlayerNames(players) {
    const names = new Map();
    for (const player of players) {
      const name = player.name.trim();
      const key = name.toLowerCase();
      if (name && !names.has(key)) names.set(key, name);
    }
    return [...names.values()];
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

  function inputAmount(amount) {
    if (!amount) return '';
    const whole = Math.floor(amount / 100);
    const fraction = amount % 100;
    return fraction ? whole + '.' + String(fraction).padStart(2, '0').replace(/0$/, '') : String(whole);
  }

  function formatRupees(amount, chipsPerRupee) {
    const rate = BigInt(chipsPerRupee);
    const paise = (BigInt(Math.abs(amount)) * 100n + rate / 2n) / rate;
    const fraction = String(paise % 100n).padStart(2, '0');
    return rupeeFormat.formatToParts(paise / 100n)
      .map(part => part.type === 'fraction' ? fraction : part.value).join('');
  }

  return {
    bank, defaultTitle, empty, carryPlayerNames, migrate, balances, simplify, paymentsFor,
    settle, undo, parseAmount, formatAmount, inputAmount, formatRupees,
  };
})();
