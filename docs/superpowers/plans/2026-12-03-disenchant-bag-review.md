# Disenchant Bag Review

**Goal** — Open a read-only ranked review of likely disenchant candidates in the current bags.

1. Extend the existing bag reader to provide item counts and binding when the client supplies them. Verify the review works with inventory snapshots disabled and leaves the saved data alone.
2. Share the tooltip's calculation for expected material value and the best sale. Sort complete, current comparisons by gain per item. Bound items compare against vendor value. Unreadable binding or missing, stale and thin prices stay unranked and carry an explanation.
3. Open a standalone window with `/everloot disenchant`. Show candidate counts, gain, and selected materials, with paging and a refresh button. Verify bag changes refresh the view, and exercise the usual add-on suite and packaging.

The Auction House coexistence check still needs a Forever client with both of the reported add-ons. The bag review contains no queue or action that consumes items.
