# Timer: a one-page spec

A command-line countdown timer, small enough to build in a few minutes.

- `node timer.js 90` counts down from 90 seconds. `node timer.js 1:30` means the same.
- It prints the time left once a second on one line, as `1:29`, `1:28` and so on, rewriting the line in place.
- At zero it prints `Time is up.` and rings the terminal bell once.
- A missing or bad argument prints `usage: node timer.js <seconds | m:ss>` and exits 1.
- No dependencies. Tests use `node --test` and cover the argument parsing and the time format.
- Commit after each working step.
