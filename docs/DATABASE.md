# Database

MongoDB, defined in `server/src/models/index.ts`. A replica set is required for transactions; Atlas always is one.

## Shared by a home (copied to every member's phone)

Each document also has `householdId`, `seq` (sync position), `version`, `deleted` (soft delete), `createdAt` and `updatedAt`.
Every collection has the index `{ householdId, seq }`.

| Collection | Main fields | Extra indexes |
|---|---|---|
| `households` | name, location, currency, timezone, ownerId, syncSeq | |
| `householdMembers` | userId, name, role (owner, admin, member, viewer) | unique `householdId + userId`; `userId + deleted` |
| `categories`, `storageLocations` | name, icon, key (set for the built-in ones) | |
| `products` | name, brand, barcode, categoryId, unit, defaultLocationId, lowStockThreshold, imageUrl, notes | unique `householdId + barcode` when set |
| `inventoryBatches` | productId, quantity, initialQuantity, expiry, manufactureDate, purchaseDate, purchasePrice, locationId, batchNumber, notes, expenseId | `productId`; `expiry.value` |
| `inventoryTransactions` | opId, productId, batchId, type, delta, quantityAfter, day, at, userId, note, reversed | `opId`; `productId + at` |
| `consumptionRecords` | opId, productId, batchId, quantity, value, beforeExpiry, day, userId | `day`; `opId` |
| `wasteRecords` | opId, productId, batchId, quantity, value, valueKnown, reason, day, userId | `day`; `opId` |
| `expenses` | store, date, items[], discount, total, paymentMethod, receiptUrl, notes, createdBy | `date` |
| `budgets` | month, amount (applies until a later month has one) | unique `householdId + month` |
| `shoppingLists` | name, createdBy | |
| `shoppingListItems` | listId, name, productId, categoryId, quantity, unit, purchased, purchasedBy, batchId | `listId` |
| `warranties` | name, productId, shop, boughtOn, endsOn, price, serial, billUrl, imageUrl, notes, replacedOn[], createdBy | `endsOn` |
| `auditLogs` | type, userId, at, params, entityId | `at` |

`expiry` and `manufactureDate` are `{ value, precision }`, where precision is `day` or `month`.

## Private to an account

| Collection | Purpose | Removed automatically |
|---|---|---|
| `users` | name, email (unique), password hash, reset code hash | |
| `deviceSessions` | one per signed-in phone: refresh token hash, push token, last use | at expiry |
| `invitations` | code hash (unique), role, who used it | at expiry |
| `notifications` | in-app inbox, with a unique `dedupeKey` per user | after 90 days |
| `notificationPreferences` | per user and home | |
| `syncOperations` | commands already applied, unique `householdId + opId` | after 180 days |

## On the phone (SQLite)

| Table | Purpose |
|---|---|
| `docs` | the home's documents as last confirmed by the server |
| `outbox` | commands waiting to be sent, or needing a decision |
| `meta` | sync cursor and small settings |
