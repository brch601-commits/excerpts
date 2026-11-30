# Logic tests

Runs the pure parts of the app (migrations + every SQL statement, quote
rotation, timer/overtime engine, analytics, day evaluation, media cleanup)
against a real SQLite engine (`node:sqlite`, Node 22+) with the Expo modules
mocked. No emulator needed.

```bash
npm run test:logic
```
