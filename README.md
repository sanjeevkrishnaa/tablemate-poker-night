# Tablemate

A browser-only poker ledger with an interactive graph of the bank and active players.

## At the table

- Add players, then drag from the chip sender to the recipient and enter the amount. Use **Transfer chips** to choose both nodes with a keyboard or on a touch screen. A transfer makes the recipient owe the sender. To log returned chips, transfer them from the player back to the bank.
- Select any node to see its net balance and who should pay whom. Tablemate nets out intermediate debts across the whole table, including the bank.
- After making the listed payments, choose **Settle up & remove** and confirm. The player leaves the graph and their settlement stays in Activity. **Undo last entry** can reverse the most recent transfer or settlement.

## Run locally

Open `index.html` in a modern browser. The game is saved in that browser's local storage, and previous Tablemate sessions are loaded automatically. Use **Game settings → Export ledger** to download a JSON copy.

## Publish with GitHub Pages

The workflow in `.github/workflows/pages.yml` deploys this site to GitHub Pages whenever changes are pushed to `main`.

In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**. The public site will be available at:

`https://sanjeevkrishnaa.github.io/tablemate-poker-night/`
