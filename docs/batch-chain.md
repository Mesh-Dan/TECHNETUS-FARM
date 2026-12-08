# Hatchery to Brooding and Bird Stock

Confirm the actual hatch date and count in Hatchery. On the first transfer,
record the saleable count for the whole setting and any additional hatch costs.
The linked egg batch supplies egg cost where available; an older hatch needs a
verified manually supplied egg cost. The first transfer freezes this costing basis.

Move all or part to Brooding or directly to Bird Stock. Before moving from
Brooding, record its current live count and cumulative feed, medicine and other
costs. The move simultaneously reduces brooding's current count and creates a
new stock lot with its original hatch date and carried cost. Previously moved
costs are deducted before allocating the balance to later live birds.

Only move chicks not already entered at the destination. Existing manually
entered records are not imported or matched automatically. Movements and their
source costs are retained in the audit trail. Ordinary quantity updates and
shared-reservation pickups can still adjust stock; they cannot rewrite the lot's
identity or cost. Shared reservations using linked stock take the bird unit cost
from that lot. The Bird Stock summary shows farm gross margin on linked sales
before delivery and other order expenses. The workflow does not auto-post
biological-asset revaluations or inventory capitalization journals.

Regression check:
`npm install --no-save @electric-sql/pglite && node tests/batch-chain.cjs`.
Apply the database migration and publish the matching web revision only after
approval. The remote preview is read-only for movements.
