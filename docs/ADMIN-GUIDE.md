# Admin guide

Sign in at `PUBLIC_URL/?billing=nutterxtech`.

| Section | Use it to |
|---|---|
| Overview | See totals, the last 7 days and recent activity |
| ISPs | Create, edit, suspend, delete ISPs, assign a billing package, record payments, **Open dashboard** |
| Packages | Your price list for ISPs: monthly fee, % of hotspot sales, fee per PPPoE client |
| Routers | Check which routers are online |
| Users | See the latest connections and disconnect a user |
| Activity | Who changed what |
| System | Server details and configuration warnings |

**Open dashboard** signs you in to that ISP for up to 12 hours. A yellow bar shows you are there as admin;
use **Return to admin** to go back. Changes made this way are logged as `admin`.

**Suspending** an ISP stops its captive portal and router check-ins. Users already online stay on until their time ends.

## Billing ISPs
For each calendar month: monthly fee + percent of that month's voucher sales + fee for each currently
active PPPoE client. Record what you receive under ISPs → **Billing**. Unpaid amounts are not carried
into the next month and nothing is suspended automatically. To manage an ISP's internet packages, use **Open dashboard**.
