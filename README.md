# Tablemate

A shared poker ledger with an interactive graph of the bank and active players.

## At the table

- Add players, then drag from the chip sender to the recipient and enter the amount. Use **Transfer chips** to choose both nodes with a keyboard or on a touch screen. A transfer makes the recipient owe the sender. To log returned chips, transfer them from the player back to the bank.
- Save a **Default buy-in (chips)** to prefill new transfers. Save **Chips per ₹1** to show rupee equivalents alongside balances and suggested payments. New games inherit both settings from the most recent game. Changes on a table apply to that game.
- Select any node to see its net balance and who should pay whom. Tablemate nets out intermediate debts across the whole table, including the bank.
- After making the listed payments, choose **Settle up & remove** and confirm. The player leaves the graph and their settlement stays in Activity. **Undo last entry** can reverse the most recent transfer or settlement.

## Live games and history

Open the [live Tablemate site](https://tablemate-poker-night.prettybaron1.chatgpt.site/). Anyone with the link can see active and past games. Choose **Enable editing** and enter the host's edit code to change either kind of game. Tablemate checks for updates every four seconds while the tab is visible.

- **New game** starts another live table alongside any existing ones. The default name uses the date in India followed by **Morning** from 5 a.m., **Afternoon** from noon, **Evening** from 5 p.m. or **Late Night** from 10 p.m.
- Select **Carry over players** in the new-game dialog to copy names from the most recent game. The new table starts with empty balances and activity.
- Use the **Games** picker to switch tables. **End game** moves that table to **Past games**, where it remains available for edits. Share a game's URL to open that table directly on another device.
- Use **Game settings → Export ledger** to download the selected game's ledger. If you already have a JSON export from the old app, attach it when starting a new game to load those records into the shared table.

## Hosting

The production site uses a managed Cloudflare Worker with D1 storage through Sites. GitHub Pages redirects the previous URL to that deployment. For deployment, run `node server/build.mjs` to build the Worker. The Sites project uses the `DB` binding, the migration under `drizzle/`, and the secret `TABLEMATE_EDIT_CODE`.

To host on a laptop, use Node.js 24 or newer. Create an untracked `.env` file containing a long, random `TABLEMATE_EDIT_CODE`, then start the server:

```powershell
$env:TABLEMATE_HOST = '0.0.0.0'
node --env-file=.env server/local.mjs
```

Open `http://<laptop-LAN-IP>:8765/` from devices on the same Wi-Fi. The laptop must stay awake and its firewall must allow connections to the server port. The local SQLite database lives in `.tablemate/` by default. This is a separate installation with its own games. Use the hosted HTTPS site for access away from the local network.
