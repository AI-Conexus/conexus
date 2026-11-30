# The browser with agent-browser

Use it when `agent-browser` is on the machine. Open the local address the dev server prints, such as `http://localhost:5173`, never a public address.

1. Open the page: `agent-browser open <address>`.
2. Read it: `agent-browser snapshot -i`. The output lists the elements with refs such as `@e3`.
3. Act by ref: `agent-browser click @e3`, `agent-browser fill @e4 "texto"`.
4. After any page change, run `snapshot -i` again: a ref from before a navigation stops working.
5. Check for errors: `agent-browser console`, `agent-browser errors` and `agent-browser network requests`.
6. Close it at the end: `agent-browser close`.

Use `agent-browser wait --text "<texto esperado>"` when an element is not there yet. An empty snapshot usually means the page is still loading.

## Screenshot

Prefer the snapshot, which tells you whether an element exists and whether the page loaded. Take a screenshot only for what the tree cannot show, such as layout, color or a chart: `agent-browser screenshot /tmp/tela-1.png`, then read the file, and take few of them.

## What to report

Say what you opened, what you clicked, what you saw and what failed. When `errors` or `console` shows an error, fix the app and test again before you hand it over.
