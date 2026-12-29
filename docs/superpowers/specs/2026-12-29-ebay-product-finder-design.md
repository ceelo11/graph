# eBay product finder: design

**Why:** cut many product ideas down to a few worth testing as eBay dropshipping listings, with the reasons shown.

**Goals:** find candidates on eBay, work out true profit, rank, and flag what is unverified.
**Not goals:** listing, ordering, ads. **Failure would be:** a confident verdict built on guessed data, or one that breaks eBay policy.

**Constraints:** eBay permits dropshipping only from wholesale suppliers, not retailers or marketplaces. US site, any niche.

**Approaches**
- Local web app with JSON storage and no dependencies: private and simple. Chosen.
- Hosted app: reachable anywhere, but needs accounts, hosting and secret storage.
- One-off research reports: quickest, but nothing to keep and re-rank.

**Changed from the first idea:** the owner narrowed it to eBay, so units sold and eBay fees replace social trends and ad budget.

**Later:** supplier price lookup (for example CJdropshipping), once its API is reachable and a key exists.
