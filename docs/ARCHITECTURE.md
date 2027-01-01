# Architecture

```
app/        Screens and navigation (Expo Router)
src/        Mobile code: components, features, stores, local database, services, translations
shared/     Pure TypeScript used by the phone AND the server: types, validation, business rules, label/bill reading
server/     REST API, Socket.IO, MongoDB models
tests/      Tests for shared code and the app. Server tests are in server/tests
plugins/    Expo build plugin (short C++ paths on Windows)
```

## One set of rules, two places

Every change to a home is a **command**, for example `stock.consume` or `list.checkout`. Commands are defined once in
`shared/commands.ts` with their Zod validation in `shared/schemas.ts`.

1. The phone runs the command on its SQLite copy straight away, so the screen reacts at once, online or not.
2. The command is stored in the `outbox` table in the same SQLite transaction.
3. The server runs the same command in a MongoDB transaction. Its result is the truth.
4. The phone pulls the changed documents and re-applies anything still waiting in the outbox on top.

The server never trusts the phone: it checks the session, the membership, the role and the payload for every command.

## Sync

| Concern | How it works |
|---|---|
| What changed? | Each home has a counter (`syncSeq`). Every written document gets the next value in `seq`. A phone asks for everything after its cursor. |
| Live updates | Socket.IO only says "home X is now at seq N". The phone then pulls. A missed message costs nothing. |
| Sent twice | Each command has an `opId`. `syncOperations` has a unique index on it, so it is applied once. |
| Two people edit | Edits send the changed fields and the values they started from. Different fields merge. The same field gives `CONFLICT`, and the person chooses in More → Sync. |
| Using stock | Sent as "use 0.5 kg", never as "the stock is now 1 kg", so two people can use the same packet offline. |
| No longer possible | For example not enough left. Shown in More → Sync; never dropped silently. |
| Place or category gone | A product added offline to a place or category that was deleted meanwhile is still saved, without one. |
| Photos | Uploaded just before the command that needs them. If only the photo fails, the rest is still saved. |

## Values

- Money is whole cents. Quantities have at most 3 decimals. Neither is added up as raw decimals.
- Calendar days are strings (`2026-12-27`) in the home's time zone. A packet that only says "JAN 2027" is stored as a month.
  It counts as expired after the last day of that month.
- Stock is used first-expired-first-out unless a packet is chosen.

## Reading packets and bills

ML Kit reads text on the phone. `shared/ocr` turns the lines into dates, names, prices and bill items, each with a
confidence. A date that is ambiguous, unlabelled or hard to read is always shown for confirmation. For a barcode, only the number is sent
to the API, which looks it up in the home's own products first and then in Open Food Facts.

Printed dates are the hardest part: dots, shiny film, faint ink. `PacketReader.kt` therefore reads each picture three times (evened-out
contrast, dots joined into strokes, plain), and `mergeReadings` compares the results. A date seen in several readings is trusted; when readings
disagree, or the day and month could be swapped, the user chooses. In expiry mode the scanner takes pictures by itself, at most ten, and
deletes each one after reading it. iOS still reads each picture once.

## Reminders and notifications

- **Expiry reminders** are scheduled on the phone, so they work without internet or a push service.
- **Low stock, budget and family news** are created by the server and shown in the app. They also arrive as push messages once
  EAS and Firebase are set up (see DEPLOYMENT.md).

## Security

- Passwords: scrypt. Access tokens: 15 minutes. Refresh tokens are stored hashed and replaced on every use; reusing an old one ends that session.
- On the phone, tokens are kept in the secure store (Android Keystore / iOS Keychain).
- Every household route checks membership and role on the server. Photos also need a signed-in member.
- Invitation codes are stored hashed, work once and end after 7 days. Reset codes end after 15 minutes and allow few attempts.
- Rate limits on login, registration, reset and invitations. Helmet headers. Unknown fields are refused by Zod and Mongoose.
- The mobile app contains no database or provider credentials, only the API address.
