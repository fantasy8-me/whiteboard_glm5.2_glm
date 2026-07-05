# src/components

React UI components: `Toolbar`, `TextEditor`, `ShareButton`.

## TextEditor commit-once guard

`TextEditor` commits the edited text through `finish()`, which is reachable
from TWO events: the textarea's `onKeyDown` (Escape) and `onBlur`. Calling
`editingStore.clear()` inside `finish()` unmounts the textarea, which fires
`blur` synchronously — so a naive `finish()` runs twice and writes the
`doc.update` twice. The redundant second write lands as a separate no-op undo
step (when it falls outside `UndoManager.captureTimeout`), which breaks undo
granularity for text edits.

`committedRef` (a `useRef(false)`, reset in the "start editing" effect) guards
`finish()` so each edit session commits exactly once. **When modifying the
commit/finish flow, preserve this guard** — otherwise undo of a text edit
becomes flaky (the first undo pops the redundant step instead of reverting the
text).

## Re-editing after an external doc change

The textarea's `value` is React state loaded from `doc.get(id).text` in an
effect when editing starts. If the underlying element changes while the editor
is CLOSED (e.g. an undo/redo reverts the text), that React state is stale until
the next edit session opens and the effect re-loads it. On re-edit the textarea
mounts with the stale value for one frame before the effect flushes the current
doc text. Tests that read `textarea.value` right after opening the editor must
wait for the value to stabilize; the committed doc value is always correct.
