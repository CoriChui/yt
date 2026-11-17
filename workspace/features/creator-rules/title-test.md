# Title test on outlier rows

Run on 2026-11-18: 444 unique titles from 51 searches. The score is views over the channel's usual views, and the table shows the median.

Read it as a lead and never as proof. Three caveats:

- These are winners only. Every row is an outlier, so the test compares winners with winners and cannot say what makes a title lose.
- One search per folder, so the rows lean to the topics we searched.
- The rows hold titles only, because thumbnails are not stored, so no thumbnail claim can be checked here.

## Features

| Feature | With: titles | With: median | Without: titles | Without: median |
|---|---|---|---|---|
| a number in the title | 171 | 4.35x | 273 | 3.52x |
| first person (I, my, we) | 136 | 3.72x | 308 | 3.61x |
| Title Case | 320 | 3.42x | 124 | 5.06x |

## Length

| Characters | Titles | Median |
|---|---|---|
| up to 40 | 97 | 3.58x |
| 41 to 60 | 231 | 3.36x |
| over 60 | 116 | 5.5x |

The hypotheses these feed are in `hypotheses.md` (R69, R123 and the title rules).
