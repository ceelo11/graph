# eBay product finder

Ranks products by whether they are worth dropshipping on eBay, and marks each *test*, *watch* or *skip*.
It only does research: it never lists, buys or messages anyone.

## Start

Needs Node 22 or newer.

    npm start

Then open http://localhost:3000.

To search eBay from the page, copy `.env.example` to `.env`, add your eBay developer keys, and restart.
Without keys you can still add products by hand or import a CSV.

## CSV columns

`name` is required. Optional: `price, cost, shipping, shipDays, sold90, active, supplierType` (wholesale or retail),
`branded, risky, fragile` (yes or no), `supplierUrl, ebayUrl, notes`. Blank means unknown.

## How it decides

- **Score:** demand 35, profit 30, competition 20, delivery 15. Unknown parts are left out of the score.
- **Skip:** retail supplier, brand-name, risky, fragile or bulky, under $4 or 12% profit, over 10 days' delivery, or a score under 45.
- **Watch:** something is still unknown, or the score is 45 to 64.
- **Test:** everything is known and the score is 65 or more.

Fees assume eBay's 13.6% rate plus the per-order fee and 8% sales tax. Rates vary by category; change them in `src/score.js`.

eBay's search does not report market-wide sales. Search results estimate sales from a single listing, so confirm
them with Product Research in Seller Hub before buying.
