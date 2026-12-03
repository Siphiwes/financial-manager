/**
 * views/layout.ts — AI-WRITABLE. The document, and nothing else.
 *
 * On this template the page is YOURS to compose: the bar, the hero, every
 * section, the footer, the app shell — designed from the brief, in utilities
 * over the primitives in tailwind/components.css. Nothing here decides how
 * the page is arranged. What this file carries is the MACHINERY every page
 * needs, and it is the only markup you keep:
 *
 *   - the <head>: charset, viewport, the pre-paint line that applies the
 *     visitor's remembered light/dark choice before the first paint (keep it
 *     free of backslashes — this file is a template literal), the two
 *     stylesheet links and the three script tags IN THIS ORDER. Two links
 *     carry three stylesheets: /static/theme.css serves public/theme.css and
 *     then public/app.css, so the cascade is design.css → theme.css → app.css
 *     and your rules win. Do not add a link for app.css. motion.min.js loads
 *     before app.js so window.Motion is there when your app.js runs.
 *   - `head`: extra tags for the <head> — this is where a Google Fonts
 *     <link> goes (external stylesheets and fonts are allowed from any
 *     origin), named in theme.css as --font-display / --font-body / --font-mono.
 *   - `icon(name)`: a lucide icon from the frozen sprite, by lucide's name.
 *   - `themeToggle()`: the light/dark switch. The colours for both modes are
 *     in theme.css and behavior.js flips and remembers the attribute; all a
 *     page needs is this button somewhere in its bar. Render it once. Never
 *     write your own click handler for it.
 */

import { html, raw } from "../../lib/html";

/** An icon from the frozen sprite, by its lucide name. */
export function icon(name: string, cls = "icon"): string {
  return html`<svg class="${cls}" aria-hidden="true"><use href="/static/icons.svg#${name}"></use></svg>`;
}

/** The light/dark switch. Put it in the bar; behavior.js does the rest. */
export function themeToggle(cls = "btn btn-ghost btn-icon"): string {
  return html`<button type="button" class="${cls} theme-toggle" data-theme-toggle aria-label="Switch between light and dark mode">
    <span data-when="light">${icon("sun")}</span>
    <span data-when="dark">${icon("moon")}</span>
  </button>`;
}

export function layout(
  title: string,
  body: string,
  opts: {
    /** Extra <head> markup — a Google Fonts link, a meta description. A pre-built fragment. */
    head?: string;
    /** Classes on <body> — a ground, a font, a min-height. */
    bodyClass?: string;
    /** <html lang>. */
    lang?: string;
  } = {},
): string {
  return html`<!doctype html>
<html lang="${opts.lang ?? "en"}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <script>try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t)}catch(e){}</script>
  <title>${title}</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  ${opts.head ? raw(opts.head) : ""}
  <link rel="stylesheet" href="/static/design.css" />
  <link rel="stylesheet" href="/static/theme.css" />
  <script src="/static/htmx.min.js" defer></script>
  <script src="/static/motion.min.js" defer></script>
  <script src="/static/app.js" defer></script>
</head>
<body class="${opts.bodyClass ?? "min-h-screen bg-canvas text-ink"}">
  ${raw(body)}
</body>
</html>`;
}
