# Navigation map

```
Splash
├─ First start ........ /welcome (3 pages)
├─ Signed out ......... /login · /register · /forgot
├─ No home yet ........ /setup (start a home, or join with a code)
└─ Signed in
   ├─ Tabs
   │  ├─ Home ......... /            budget, quick actions, use soon, suggestions, recent activity
   │  ├─ Inventory .... /inventory   search, filters, list or grid, swipe to use or discard
   │  ├─ Scan ......... /scan        barcode · packet · expiry date · bill
   │  ├─ Expenses ..... /expenses    totals, chart, shares, purchases
   │  └─ More ......... /more
   ├─ Products ........ /products/[id] · confirm (add) · edit · batch · /inventory/activity · /inventory/groups (categories and places)
   ├─ Camera .......... /capture     opened from a form, returns to it
   ├─ Expiry .......... /expiry      list and calendar
   ├─ Expenses ........ /expenses/new · [id] · budget · stock (put a bill away)
   ├─ Shopping ........ /shopping · [id] · checkout
   ├─ Warranties ...... /warranties · [id] · edit (add and change)
   ├─ Waste ........... /analytics/waste
   ├─ Voice ........... /voice
   ├─ Notifications ... /notifications
   ├─ Family .......... /household · invite · edit · add
   └─ Settings ........ /settings/profile · notifications · appearance · dashboard · security · privacy · sync
```

`app/_layout.tsx` decides which of the four groups is reachable, so a signed-out person cannot open a household screen by link.
