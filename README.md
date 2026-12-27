# Gedara

Know what is at home, use it before it expires, see what the family spends, and find the bill when something under warranty breaks. An Android-first app (Expo, React Native) with its own API
(Node, Express, MongoDB). It works offline and shares one home between family members.

## Run it

Needs Node 22+, Android Studio with an emulator or a phone, and Java from Android Studio.

```
npm install
npm --prefix server install

npm run server:local        # API with a throwaway local database, nothing to configure
npm run build:android -- -Install
npx expo start --dev-client
```

To use MongoDB Atlas instead: copy `server/.env.example` to `server/.env`, fill it in, and use `npm run server`.

On a real phone, the phone and computer must be on the same Wi-Fi. The app then finds the API on port 4000 of the computer running Expo.
Expo Go does not work, because text recognition and speech need native code.

## Check it

```
npm test                    # shared rules, packet and bill reading, voice, translations
npx tsc --noEmit
npm --prefix server test    # API, permissions, sync and conflicts, on a throwaway database
npm --prefix server run typecheck
```

## Read more

[Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Navigation](docs/NAVIGATION.md) · [Design system](docs/DESIGN_SYSTEM.md) ·
[Deployment and settings](docs/DEPLOYMENT.md)
