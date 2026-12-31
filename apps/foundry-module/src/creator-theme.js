export const theme = `
.ts22 {
  box-sizing: border-box;
  margin: 0;
  background: #101516;
  color: #eee9dc;
  font: 15px/1.5 'Segoe UI', sans-serif;
  color-scheme: dark;
  --gold: #e4bf7b;
  --edge: #39423f;
  --mint: #91d6af;
  display: grid;
  grid-template-columns: clamp(195px, 18cqi, 280px) minmax(0, 1fr) clamp(265px, 23cqi, 380px);
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-areas: "nav main aside" "foot foot foot";
  width: 100%;
  height: 100%;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.ts22 *, .ts22 *::before, .ts22 *::after { box-sizing: border-box; }
.ts22 button, .ts22 input, .ts22 select, .ts22 textarea {
  font: inherit;
  color: inherit;
  background: #1e2627;
  border: 1px solid #48504e;
  border-radius: 5px;
  padding: 9px 14px;
  min-width: 0;
  max-width: 100%;
}
.ts22 button, .ts22 summary, .ts22 select { cursor: pointer; }
.ts22 button:hover:not(:disabled), .ts22 input:focus, .ts22 select:hover, .ts22 summary:hover {
  border-color: var(--gold);
  color: #ffdea2;
}
.ts22 button:disabled { opacity: .4; cursor: default; }
.ts22 button[aria-pressed="true"], .ts22 .picked {
  background: #1c3931;
  border-color: #63987d;
  color: #b5e9c9;
}
.ts22 nav, .ts22 main, .ts22 aside {
  overflow: auto;
  scrollbar-width: thin;
  scrollbar-color: #495450 transparent;
  min-width: 0;
}
.ts22 nav {
  grid-area: nav;
  background: #151c1e;
  padding: 30px 18px;
  border-right: 1px solid var(--edge);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ts22 nav .caps { margin: 0 12px 16px; }
.ts22 nav button {
  display: flex;
  align-items: center;
  text-align: left;
  gap: 13px;
  border-color: transparent;
  background: none;
  color: #bbc5c3;
  padding: 12px;
  font-size: 16px;
  width: 100%;
}
.ts22 :is(button, select, input) { height: auto; min-height: 34px; line-height: 1.35; }
.ts22 button { white-space: normal; overflow-wrap: anywhere; }
.ts22 nav button { display: grid; grid-template-columns: 29px minmax(0,1fr); gap: 2px 10px; flex: none; padding: 8px; }
.ts22 nav button small.grow { display: none; }
.ts22 nav button small { grid-column: 2; margin: 0; text-align: left; }
.ts22 .land svg, .ts22 .token { display: block; }
.ts22 h3 { margin: 0; text-align: left; }
.ts22 nav button[aria-current="true"] {
  color: var(--gold);
  background: linear-gradient(90deg, #473c27aa, #352f2444);
  border-color: #635336;
}
.ts22 nav i, .ts22 button.pick {
  font: 14px Georgia;
  border: 1px solid #57615e;
  width: 29px;
  height: 29px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  flex-shrink: 0;
  font-style: normal;
}
.ts22 nav [aria-current="true"] i { border-color: var(--gold); }
.ts22 nav .ok, .ts22 button.pick[aria-pressed="true"] { color: var(--mint); border-color: #548a72; }
.ts22 nav small { margin: 22px 12px 0; color: #aebbb8; }
.ts22 main {
  grid-area: main;
  background: radial-gradient(ellipse at top, #212c2c, transparent 81%);
  padding: 30px clamp(18px, 3vw, 56px);
}
.ts22 main > div { max-width: 900px; margin: auto; }
.ts22 .tabs { display: flex; flex-wrap: wrap; margin: 24px 0 14px; gap: 7px; }
.ts22 .tabs button { flex: auto; padding: 8px 10px; }
.ts22 .card, .ts22 dialog {
  border: 1px solid var(--edge);
  background: #1a2224;
  border-radius: 7px;
  padding: 16px;
  margin-top: 12px;
}
.ts22 .score-pool { display:grid; grid-template-columns:repeat(6,1fr); gap:6px; margin:10px 0; }
.ts22 .score-pool > * { text-align:center; border:1px solid var(--edge); border-radius:5px; padding:6px 0; color:var(--gold); font-weight:bold; }
.ts22 .score-pool s { opacity:.55; text-decoration:line-through; }
.ts22 .card.picked { border-color: #679b7b; background: #1a302b; }
.ts22 .card p { margin: 5px 0; }
.ts22 .ability {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(70px, 1fr) 48px;
  align-items: center;
  gap: 12px;
  padding: 12px 15px;
  margin-top: 8px;
}
.ts22 .ability b { font: 22px Georgia; color: var(--gold); text-align: center; }
.ts22 .ability select { font-weight: bold; text-align: center; padding: 7px; }
.ts22 .ability small { display: block; margin-top: 2px; color: #aebbb8; }
.ts22 .svg { color: var(--gold); width: 36px; height: 36px; flex-shrink: 0; }
.ts22 .primary {
  background: linear-gradient(#e8cc91, #cfa560);
  color: #211a0e;
  border-color: #f0d4a1;
  font-weight: 650;
  min-width: 145px;
}
.ts22 .primary:hover:not(:disabled) { color: black; filter: brightness(1.12); }
.ts22 aside {
  grid-area: aside;
  border-left: 1px solid var(--edge);
  padding: 0 20px 20px;
  text-align: center;
  background: #151c1e;
}
.ts22 footer { grid-area: foot; flex-wrap: wrap; }
.ts22 .land {
  margin: 0 -20px 17px;
  position: relative;
  height: 155px;
  border-bottom: 1px solid #796443;
}
.ts22 .land svg, .ts22 .land img, .ts22 .hero img { width: 100%; height: 100%; object-fit: cover; }
.ts22 .stats, .ts22 .vitals, .ts22 .pair { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 20px 0; }
.ts22 .stats > div { border: 1px solid var(--edge); padding: 7px; background: #11191b; border-radius: 4px; }
.ts22 .stats b, .ts22 .vitals b { display: block; font: 23px Georgia; margin: 2px; }
.ts22 .stats span { color: var(--mint); font-size: 14px; }
.ts22 .vitals > div + div { border-left: 1px solid var(--edge); }
.ts22 .line, .ts22 details { border-top: 1px solid var(--edge); padding: 11px 0; text-align: left; }
.ts22 .line { display: flex; gap: 12px; justify-content: space-between; overflow-wrap: anywhere; }
.ts22 .line span { text-align: right; }
.ts22 summary { color: var(--gold); cursor: pointer; }
.ts22 details p { margin-top: 8px; font-size: 14px; }
.ts22 details details { margin: 9px 0 0 15px; padding-bottom: 0; }
.ts22 main section:has(select[data-gear]) { margin:12px 0; padding:12px; border:1px solid var(--edge); border-radius:6px; }
.ts22 main label:has(select[data-gear]) { display:block; color:var(--gold); }
.ts22 main label:has(select[data-gear^="slot"]) { margin:9px 0 0 14px; color:var(--mint); }
.ts22 main select[data-gear] { margin-top:4px; }
.ts22 .card.compact { position:relative; margin-top:5px; padding:5px 10px; }
.ts22 .compact > details { border:0; padding:0; margin:0; }
.ts22 .compact > details > summary { display:flex; gap:10px; align-items:center; min-height:31px; margin-right:39px; list-style:none; }
.ts22 .compact > details > summary b { color:#eee9dc; }
.ts22 .compact > details > summary small { margin-left:auto; text-align:right; color:#b6c2bc; max-width:48%; }
.ts22 .compact > details[open] > summary i { color:var(--mint); }
.ts22 .compact .doc-body { padding:6px 0; }
.ts22 button.pick .pick-outline { width:15px; height:15px; box-sizing:border-box; border:2px solid currentColor; border-radius:2px; background:transparent; pointer-events:none; }
.ts22 button.pick:hover, .ts22 button.pick:focus-visible { color:var(--gold); border-color:currentColor; cursor:pointer; }
.ts22 button.pick { position:absolute; top:6px; right:9px; padding:0; min-height:0; font-family:"Segoe UI Symbol", sans-serif; font-size:19px; line-height:1; color:#b8c1be; }
.ts22 .choice { margin-left: auto; align-self: center; }
.ts22 .pair { grid-template-columns: 1fr 1fr; gap: 0 16px; margin: 0; }
.ts22 .pair label { min-width: 0; display: grid; gap: 5px; margin: 12px 0; }
.ts22 .pair > .ts22-identity { display: contents; }
.ts22 .pair label:has([data-identity="name"]) { grid-column: 1 / -1; }
.ts22 aside .token { margin-inline: auto; }
@media (max-height: 820px) {
  .ts22 main { padding-block: 14px; }
  .ts22 nav { padding-block: 14px; }
  .ts22 nav small { margin-block: 4px; }
  .ts22 .tabs { margin-block: 9px; }
  .ts22 .card.ability { margin-top: 6px; padding-block: 5px; }
}
.ts22 textarea { resize: vertical; min-height: 80px; }
.ts22 .error { color: #ffb295; }
/* Required-choice gate: an unfulfilled advancement group is boxed in red. */
.ts22 .missing-required {
  outline: 2px solid #c4553d;
  outline-offset: 5px;
  border-radius: 8px;
  background: rgba(196, 85, 61, .08);
  box-shadow: 0 0 0 6px rgba(196, 85, 61, .12);
}
.ts22 .missing-required select { border-color: #c4553d; color: #ffd9cd; }
/* The step rail is gone; the sidebar names only the current step. */
.ts22 nav .current-step {
  display: block;
  margin-block: 10px;
  padding: 10px 12px;
  border: 1px solid var(--gold);
  border-radius: 6px;
  background: rgba(228, 191, 123, .06);
  color: #ffdea2;
  font-weight: 600;
  letter-spacing: .3px;
}
.ts22 .hint, .ts22 p { color: #aebbb8; }
.ts22 h1, .ts22 h2, .ts22 h3, .ts22 .name { font: normal 34px/1.25 Georgia, serif; margin: 0; }
.ts22 h2, .ts22 .name { font-size: 23px; }
.ts22 h3 { font-size: 20px; }
.ts22 h1 { margin: 5px 0 8px; }
.ts22 .caps { color: var(--gold); font: bold 11px/1.5 'Segoe UI', sans-serif; letter-spacing: 2px; text-transform: uppercase; }
.ts22 .row { display: flex; align-items: center; gap: 14px; }
.ts22 .grow { flex: 1; }
.ts22 small { color: #aebbb8; font-size: 13px; }
.ts22 .token { border-radius: 100%; width: 55px; height: 55px; object-fit: cover; border: 2px solid var(--gold); }
@container (max-width: 1050px) {
  .ts22 { grid-template-columns: clamp(175px, 16cqi, 220px) minmax(0, 1fr) clamp(230px, 20cqi, 300px); }
  .ts22 nav { padding: 18px 8px; }
  .ts22 aside { padding: 0 12px 12px; }
  .ts22 .land { margin: 0 -12px 10px; }
}
@container (max-width: 900px) {
  .ts22 {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(80px, 3fr) minmax(80px, 2fr) auto;
    grid-template-areas: "nav" "main" "aside" "foot";
  }
  .ts22 nav { flex-direction: row; padding: 6px; border-right: 0; border-bottom: 1px solid var(--edge); overflow-x: auto; overflow-y: hidden; }
  .ts22 nav button { width: max-content; }
  .ts22 nav small { display: none; }
  .ts22 aside { width: 100%; border-left: 0; border-top: 1px solid var(--edge); }
}
/* Foundry frames the app with its own padding and 14px base; the workspace
   owns every pixel inside the frame so the footer and panels stay flush and
   fully visible at any window size. The frame is also the size container, so
   layout follows the resized window, never the monitor. */
.application.tomeshare:has(.ts22) {
  container-type: inline-size;
}
.application.tomeshare:has(.ts22) > .window-content {
  padding: 0;
  overflow: hidden;
}
`;
