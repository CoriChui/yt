// The words of a text as the kit lays them out (split on single spaces, one every `step` from `at`), for a scene's reveal plan.
export const wordsOf = (text, at, step) => String(text).split(' ').map((w, i) => ({ text: w, at: at + i * step }))
