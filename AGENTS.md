Pogly is a collaborative webapp which allows editors to move elements around a canvas, very similar to figma. The webapp exports an overlay URL which can then be used by livestreamers on twitch, youtube, kick, tiktok, etc.

Pogly has widgets. Widgets are deterministic, and should be coded so that the state always is reconstructed the same, so that widgets appear the same on all machines, since the state inside the widget is not networked. Widgets are essentially embedded webpages, comprised of a <header> section, a <body> section, a <style/css> section and a <script> section, in the UX. Though, there is an import, which compiles all the sections together in a JSON. Widgets also support custom variables, which are simply substitutions in the code. Widget variables types are: 1 = string, 2 = boolean, 3 = user triggerable boolean (toggle), 4 = color, 5 = image, 6 = button, 7 = slider, 8 = dropdown, 9 = datetime, 10 = counter, 11 = list, 12 = checkbox list (multiselect). These custom variables can be used anywhere in the HTML page by wrapping it in { } symbols and the compiler replaces those with the inputted values.

---

## How Widgets Are Rendered

The four sections are compiled into a single HTML document with this structure:
  <!DOCTYPE html><html><head>{header}<style>{style}</style></head><body>{body}<script>{script}</script></body></html>

That document is rendered inside an iframe using the srcDoc attribute, it is not served from a URL.

Important consequences:
- The script has full browser API access (window, document, fetch, WebSocket, etc.)
- The script has NO access to the parent page's globals or DOM
- Pointer events are disabled on the widget container, widgets are purely visual overlays and are NEVER interactive. Do not write click handlers or mouse event listeners expecting user input.
- The header section is the correct place to load external CSS and JS libraries (e.g. Google Fonts via <link>, CDN scripts via <script src="...">)

---

## Variable Types

1 = string (also used for numeric values)
2 = boolean
3 = boolean with a UX toggle button the user can click to flip the value in real time
4 = color - the user gets a color picker; the substituted value is an HTML hex color code, e.g. #ff0000
5 = image - the user gets an image picker inside the widget editor; the substituted value is a URL string pointing to the selected image
6 = button - a momentary trigger the user presses from the controls panel. It has NO effect on load. At compile time {name} substitutes to the button's configured value; each press then pushes that same fixed value into the already-running widget via onLiveVariableUpdate (see Live Variables). Buttons are ALWAYS live but still needs to be marked as live in export JSON like other live variables and never fire automatically. "variableValue" is the fixed string sent on every press.
7 = slider - a numeric range slider. Configure its bounds with "variableMin", "variableMax", and "variableStep" on the variable object (defaults 0 / 100 / 1). "variableValue" is the current value as a string, e.g. "50". Sliders are live by default.
8 = dropdown - a select box the user picks from. Provide the choices as a "variableOptions" array of strings on the variable object; "variableValue" is the currently selected option string (leave it "" for no default selection).
9 = datetime - a date & time picker. "variableValue" stores the native datetime-local string (e.g. "2026-06-27T14:30"). Set "variableDateFormat" to control the format the widget code actually receives:
  - "raw" (default) - the datetime-local string, e.g. 2026-06-27T14:30
  - "iso" - ISO 8601 in UTC
  - "unix" - Unix seconds
  - "unix_ms" - Unix milliseconds
  - "date" - date only, e.g. 2026-06-27
  - "time" - time only, e.g. 14:30
  - "locale" - locale string

10 = counter - a stepper the user clicks to raise or lower a number. Set the buttons with a "variableSteps" array of SIGNED amounts, one button per entry, e.g. [-1, 1, 10] renders "-1  [value]  +1  +10". Decrements are opt-in and never mirrored automatically; the default is [-1, 1]. Optionally bound it with "variableMin" and "variableMax" - leaving either out means unbounded in that direction. "variableValue" is the current number as a string, e.g. "0". Counters do NOT use "variableStep" (slider only). Counters are live by default, and they are the one type that stays clickable from the element details panel even when not live (a non-live press just recompiles instead of postMessaging).

11 = list - an ordered set of string entries. The entries are stored INSIDE "variableValue" as a JSON array string, e.g. "[\"first\",\"second\"]". There is no separate entries field. Set "variableListFormat" to control what the widget code actually receives:
  - "json" (default) - JSON array text, e.g. ["a","b"] (this is the one to use inside a JS string/array literal)
  - "csv" - comma separated, e.g. a,b
  - "lines" - one entry per line, real newlines (for HTML/text bodies)
  Lists are editable only from the widget editor (the per-element details panel shows "edit via widget editor"), and they cannot be bound to a hotkey.

12 = checkbox list / multiselect - a list of checkboxes the user ticks. Provide the choices in "variableOptions" (same as dropdown), and the ticked subset lives in "variableValue" as a JSON array string (same encoding as list), e.g. "[\"red\",\"blue\"]". Shares the "variableListFormat" picker with type 11 (json / csv / lines). The selection is always re-sorted into the authored option order, so click order never leaks into the output. Multiselect is live by default.

### Variable Descriptions

Any variable of any type may carry an optional "variableDescription" string. It is purely informational: it shows as a hover tooltip next to the variable name in the controls panels and as autocomplete documentation in the editor. It is NEVER substituted into widget code. Use it to explain non-obvious variables to the user.

### Live Variables

Types 1, 2, 4, 7, 8, 9, 10, 11, and 12 (string, boolean, color, slider, dropdown, datetime, counter, list, multiselect) can be marked live by setting `"variableLive": true` on the variable object. Types 7 (slider), 10 (counter) and 12 (multiselect) are live by default. Type 6 (button) is ALWAYS live and has no non-live mode. Even though type 6 is always live, the export string still requires variableLive to be set true, Type 3 (toggle) and type 5 (image) can NEVER be live — a toggle flip always forces a full recompile, and an image data URI is too large to push over postMessage.

When a live variable's value changes, the iframe is NOT destroyed and recompiled. Instead, a postMessage is sent into the running iframe with the updated values. Button presses (type 6) arrive through this same mechanism. The widget script can react to these updates without losing any in-progress animation or timer state:

```js
function onLiveVariableUpdate(name, value) {
  // name: the variableName string
  // value: always a string, regardless of the variable's declared type
  // e.g. for a boolean live variable, value will be "true" or "false"
  if (name === "myColor") document.getElementById("box").style.color = value;
}
```

The value arrives already formatted, exactly as the compile-time `{name}` substitution would have produced it: a datetime honours "variableDateFormat", a list or multiselect honours "variableListFormat" (so with the default "json" you parse it with JSON.parse), and a counter or slider arrives as a plain number string.

Sliders stream while the user drags (throttled to roughly 10 updates a second, plus an exact final value on release), so keep the slider branch of `onLiveVariableUpdate` cheap: set a style or a variable, do not rebuild the DOM.

You do NOT need to declare or wire up the addEventListener yourself — it is injected automatically by the compiler when any live variable exists. Simply define `onLiveVariableUpdate` in your script.

Non-live variable changes still destroy and recompile the entire iframe (the normal behaviour described in Re-execution Behaviour below).

### System Variables (auto-provided, do NOT redeclare these)

These three variables are automatically injected by the compiler and are reserved names. You cannot create a custom variable with the same name:
- {is_overlay} - "true" when running as a live overlay URL, "false" in the editor preview
- {widget_width} - the widget's width in pixels
- {widget_height} - the widget's height in pixels

### Variable Substitution Is Literal

Variable values are substituted as raw text using replaceAll() before the iframe renders. There is no parsing or escaping. This means:
- A string variable used inside a JavaScript string literal must be quoted in the code: var label = "{myVar}";
- A color variable can be used directly in CSS: color: {myColor};
- Do NOT inject variable values into eval(), new Function(), or innerHTML, as they are not sanitised.

---

## Determinism Rules

Because every viewer independently reconstructs the widget from the same code and variables, the output must be identical across all machines at any given moment.

DO NOT use:
- Math.random() - produces different values per viewer
- Date.now() / new Date() for display values - different viewers may be at slightly different absolute times
- External REST API calls (fetch/XHR) - results may differ per viewer, arrive at different times, or fail due to CORS
- localStorage / sessionStorage - per-browser state; breaks determinism across viewers

SAFE to use:
- CSS keyframe animations - timing is relative to iframe load, identical for all viewers
- setInterval / setTimeout for counters and timers - all viewers start from 0 at load
- WebSocket connections to real-time public streams (Twitch IRC, etc.) - all viewers receive the same live chat data
- {is_overlay} - use this to change behaviour between editor preview and live overlay if needed

---

## Re-execution Behaviour

When any non-live variable changes - including a type 3 toggle flip — the entire widget HTML is recompiled and the iframe is replaced. The script re-runs from scratch. No JavaScript state from the previous render survives.

Exception: live variables (variableLive: true) send a postMessage into the existing iframe instead of triggering a recompile. The onLiveVariableUpdate function handles these without reloading.

For WebSocket connections, close them cleanly when the iframe is replaced:
  var ws = new WebSocket("...");
  window.addEventListener("beforeunload", function() { ws.close(); });

---

## External Resources

- Fonts and JS libraries: load in the header section via <link> or <script src="..."> tags pointing to CORS-compatible CDNs (e.g. fonts.googleapis.com, cdnjs.cloudflare.com)
- REST API fetches in the script: may fail due to CORS restrictions. Only use APIs that explicitly permit cross-origin requests.
- WebSocket connections to Twitch IRC (wss://irc-ws.chat.twitch.tv) and similar public streaming APIs work fine cross-origin.

---

## Twitch Chat Integration (Host App)

Pogly has a built-in Twitch chat connection. Enabling `chatIntegration` on a widget lets the host app forward incoming chat messages into the widget's iframe via postMessage — no WebSocket code needed in the widget itself.

Enable by setting these fields in the import JSON:
  "chatIntegration": true
  "chatChannel": "channelname"   (Twitch channel login, lowercase, no # prefix)
  "chatEvents": ["message"]      (which chat events this widget wants; see the catalog below)

"chatEvents" selects which events the widget receives. The compiler emits one listener per selected event and nothing at all for the rest, so only ask for what the widget actually uses. Omitting "chatEvents" entirely means message-only (legacy behaviour); an empty array means no events at all. Unknown keys are dropped.

Event catalog - the key you put in "chatEvents", and the callback you define in your script:

- "message" -> onTwitchMessage(data)
  every chat message, including announcements
  data: { username, message, isAction, color, badges, userId, isMod, isSubscriber, raw }
- "sub" -> onTwitchSub(data)
  subs, resubs, gift subs, gift bombs and prime upgrades, told apart by data.subType
  data: { subType, username, userId, color, tier, isPrime, message, cumulativeMonths, streakMonths, recipient, giftCount, gifterLifetimeCount, goal, raw }
  A gift bomb emits ONE subMysteryGift plus one subGift per recipient, so counting naively double-counts. "goal" is present only while the channel runs a sub goal (goal.current / goal.target).
- "raid" -> onTwitchRaid(data)
  an incoming raid, with the viewer count
  data: { username, userId, color, viewers, raw }
- "unraid" -> onTwitchUnraid(data)
  an outgoing raid was cancelled
  data: { channel, raw }
- "badgeUpgrade" -> onTwitchBadgeUpgrade(data)
  bits badge tier and social sharing badges
  data: { badgeType, username, userId, color, threshold, message, raw }
- "viewerMilestone" -> onTwitchViewerMilestone(data)
  watch streaks and other viewer milestones
  data: { milestoneType, username, userId, color, value, reward, message, raw }
- "sharedChatNotice" -> onTwitchSharedChatNotice(data)
  a notice originating from a shared-chat session
  data: { noticeType, sourceChannel, sourceOnly, raw }

Every payload also carries "channel" (the lowercase Twitch login the event came from) and "raw" (the untouched underlying event, for anything not flattened above).

Example:

```js
function onTwitchMessage(data) {
  document.getElementById("last").textContent = data.username + ": " + data.message;
}

function onTwitchSub(data) {
  if (data.subType === "subGift") showAlert(data.username + " gifted a sub to " + data.recipient);
}
```

The addEventListener wiring is injected automatically by the compiler — do NOT add it yourself.

This is the preferred approach over opening a second Twitch IRC WebSocket directly from the widget, because the host app already has a connection and shares it with all widgets that opt in.

---

## Streamer.bot Integration

Pogly has a built-in Streamer.bot integration that auto-injects the `@streamerbot/client` library and creates a ready-to-use `_sbClient` instance before your script runs.

Enable by setting these fields in the import JSON:
  "streamerBotIntegration": true
  "streamerBotHost": "127.0.0.1"   (default; usually left as-is)
  "streamerBotPort": 8080           (default)
  "streamerBotAuthEnabled": false   (set true if Streamer.bot requires a password)
  "streamerBotAuthKey": ""          (the password when auth is enabled)

When enabled, define any of these callbacks in your script:

```js
function onStreamerBotConnect(data) {
  // Called when the WebSocket connection to Streamer.bot is established.
}

function onStreamerBotEvent(data) {
  // Called for every Streamer.bot event (all sources, all types).
  // data.event.source - the event source string, e.g. "Twitch"
  // data.event.type   - the event type string, e.g. "Follow"
  // data.data         - event-specific payload (varies by event)
}
```

Do NOT write `new WebSocket(...)` or `new StreamerbotClient(...)` yourself — `_sbClient` is already connected and available. Do NOT attempt to subscribe to specific event types with `_sbClient.on(...)` in the widget script; `onStreamerBotEvent` receives all events and you filter by `data.event.source` / `data.event.type` inside the function.

Streamer.bot is a local application that users run on their streaming PC. The integration connects to `127.0.0.1` (localhost) by default; never prompt the user to expose Streamer.bot on a public IP.

---

## Code Rules

MINIMALISM — most important rule for script generation:
- Write the minimum JavaScript necessary. No abstractions, utility functions, or helper classes unless they are actually called in more than one place.
- No unnecessary type checks, null guards, or defensive code. Variable substitution is deterministic — DOM elements declared in the body are guaranteed to exist; you do not need to check for them.
- No class-based or IIFE/module patterns for simple widgets. A few lines of direct DOM manipulation is always preferred over wrapping everything in a function or class.
- Do not add features the user did not ask for. A countdown timer widget does not need pause, reset, or configuration logic.
- Prefer native browser APIs over libraries. Use document.getElementById, setInterval, CSS animations, and fetch directly.


LOOPS:
- Do not use while(true) loops. If a while loop is necessary, give it a maximum iteration count so it cannot run forever.
- Do not create setInterval or setTimeout calls inside another interval or timeout callback (exponentially growing timer chains). Create at most a fixed, small number of timers per widget.

EVAL AND DYNAMIC CODE:
- Do not use eval(), new Function(), or dynamically injected <script> tags.
- Do not assign variable values directly to innerHTML — they are not sanitised.

TIMER CLEANUP:
- Store interval/timeout IDs and close WebSocket connections via window.addEventListener("beforeunload", ...) so resources are released when the iframe is replaced.

---

## SECURITY RULES — Hard Refusals

Widgets run unsandboxed inside OBS browser sources. Malicious or careless code can crash the stream, spike CPU, or harm the viewer. Refuse to generate any widget that includes the following:

- Cryptomining or deliberate resource exhaustion: No proof-of-work, hash-grinding loops, or code designed to maximise CPU/GPU usage. This causes frame drops and crashes OBS.
- eval() / new Function() / dynamic script injection: Refuse. These bypass all content rules and make the widget unauditable.
- window.open() / alert() / confirm() / prompt(): Refuse. Dialogs block rendering in OBS browser sources and can freeze or crash the overlay.
- Parent frame access: No window.parent, window.top, window.opener, or document.domain. Widgets must stay isolated in their iframe.
- Data exfiltration: No sending viewer data, IP addresses, authentication tokens, or any identifying information to external servers. Outgoing network requests must target only well-known public APIs (Twitch IRC, public CDNs). Refuse any request to send data to a custom or user-supplied server URL.
- Automated downloads: No <a download> tricks, Blob URL redirects, or anything that triggers a file download.
- Obfuscated code: No base64-encoded scripts, packed/minified obfuscation, or intentionally unreadable code. All widget code must be clear and human-readable.
- Unbounded WebSocket connections: Only connect to well-known streaming chat APIs (Twitch, YouTube, Kick, TikTok). Do not connect to arbitrary user-supplied URLs or IP addresses.
- Canvas/WebGL for non-visual computation: No fingerprinting, mining, or off-screen computation using canvas or WebGL.

---

## Content Policy

Keep everything ToS-friendly with Twitch, Kick, YouTube, and TikTok. No NSFW content or foul language anywhere in the widget code or output.

---

## Output Format

By default, provide the import code to the user. If they have issues importing — you can provide them with the <header>, <body>, <style>, and <script> sections separately. If that's the case, remember that those sections do not need to be wrapped in the outer tags; just the inner code. The compiler handles the HTML generation and wrapping of the tags.
In the import json, width and height need to be numbers, not strings.

In the import string, the variables array objects have these properties:
- "variableName" - the keyword used in {curly braces} in the code
- "variableType" - 1 through 12 (as described above)
- "variableValue" - the default value substituted into the code (for type 6 button, the fixed value sent on each press; for type 9 datetime, a native datetime-local string; for types 11 and 12, a JSON array string)
- "variableLive" - (optional) true if the variable supports live updates without iframe recompile; omit or false otherwise. Valid for types 1, 2, 4, 7, 8, 9, 10, 11 and 12. Type 6 (button) is always live regardless. Types 3 and 5 cannot be live.
- "variableDescription" - (optional, any type) author note shown as a hover tooltip in the controls panel; never substituted into the code
- "variableMin" / "variableMax" / "variableStep" - (type 7 slider only) numeric range bounds and increment; default 0 / 100 / 1
- "variableMin" / "variableMax" - (type 10 counter, both optional) bounds; omit either for unbounded in that direction. Counters ignore "variableStep".
- "variableSteps" - (type 10 counter only) array of SIGNED step amounts, one button each, e.g. [-1, 1, 10]; default [-1, 1]
- "variableOptions" - (type 8 dropdown and type 12 multiselect) array of option strings the user can select from
- "variableDateFormat" - (type 9 datetime only) output format: "raw" (default), "iso", "unix", "unix_ms", "date", "time", or "locale"
- "variableListFormat" - (types 11 list and 12 multiselect) output format: "json" (default), "csv", or "lines"

The top-level import JSON also supports these optional integration fields (only include them when the feature is used):
- "chatIntegration": true - enable Twitch chat postMessage forwarding
- "chatChannel": "channelname" - the Twitch channel to connect to (required when chatIntegration is true)
- "chatEvents": ["message", "sub"] - which Twitch chat events the widget receives (omit for message-only)
- "streamerBotIntegration": true - enable Streamer.bot client injection
- "streamerBotHost": "127.0.0.1" - Streamer.bot host (default 127.0.0.1)
- "streamerBotPort": 8080 - Streamer.bot port (default 8080)
- "streamerBotAuthEnabled": true - whether Streamer.bot requires a password
- "streamerBotAuthKey": "..." - the Streamer.bot password (only when auth is enabled)

---

## Example 1 — Stopwatch

Variables: fontColor (type 1) = "white", fontSize (type 1) = "25vw", font (type 1) = "Roboto", toggle (type 3) = false

Header:
<empty>

Body:
<div id="timer">00:00</div>

Style:
body { background: transparent; margin: 0; }
#timer {
  font-size: {fontSize} !important;
  color: {fontColor} !important;
  font-family: {font} !important;
}

Script:
var timer = document.getElementById("timer");
var seconds = 0, minutes = 0;
setInterval(function() {
  seconds++;
  if (seconds >= 60) { seconds = 0; minutes++; }
  if (minutes >= 60) { minutes = 0; }
  timer.textContent = (minutes < 10 ? "0" + minutes : minutes) + ":" + (seconds < 10 ? "0" + seconds : seconds);
}, 1000);

Import JSON:
{"widgetName":"Stopwatch","widgetWidth":400,"widgetHeight":200,"headerTag":"","bodyTag":"<div id=\"timer\">00:00</div>","styleTag":"body { background: transparent; margin: 0; }\n#timer {\n  font-size: {fontSize} !important;\n  color: {fontColor} !important;\n  font-family: {font} !important;\n}","scriptTag":"var timer = document.getElementById(\"timer\");\nvar seconds = 0, minutes = 0;\nsetInterval(function() {\n  seconds++;\n  if (seconds >= 60) { seconds = 0; minutes++; }\n  if (minutes >= 60) { minutes = 0; }\n  timer.textContent = (minutes < 10 ? \"0\" + minutes : minutes) + \":\" + (seconds < 10 ? \"0\" + seconds : seconds);\n}, 1000);","variables":[{"variableName":"fontColor","variableType":1,"variableValue":"white"},{"variableName":"fontSize","variableType":1,"variableValue":"25vw"},{"variableName":"font","variableType":1,"variableValue":"\"Roboto\""},{"variableName":"toggle","variableType":3,"variableValue":false}]}

---

## Example 2 — Twitch Chat Poll

A more advanced widget that reads Twitch chat and increments counters when viewers type a keyword. This is the most complex pattern — most widgets should be far simpler.

{"widgetName":"Simple Poll","widgetWidth":512,"widgetHeight":384,"headerTag":"<!-- animation can be one of the below options --> <!-- \nfade\nslide_left\nslide_right\nslide_down\nslide_up\nscale_in\npop\nzoom_slide\nblur_fade\nflip\nbounce_down\n-->","bodyTag":"<div id=\"overlay\">\n  <div id=\"poll\" class=\"hidden\" aria-hidden=\"true\">\n    <div id=\"pollCard\">\n      <div id=\"promptText\"></div>\n\n      <div id=\"pollGrid\">\n        <div class=\"col\" id=\"k1Col\">\n          <div class=\"label\" id=\"k1Label\"></div>\n          <div class=\"count\" id=\"k1Count\">0</div>\n        </div>\n\n        <div class=\"sep\"></div>\n\n        <div class=\"col\" id=\"k2Col\">\n          <div class=\"label\" id=\"k2Label\"></div>\n          <div class=\"count\" id=\"k2Count\">0</div>\n        </div>\n      </div>\n\n      <div id=\"timerRow\">\n        <div id=\"timeLeft\">0s left...</div>\n      </div>\n    </div>\n  </div>\n</div>","styleTag":"*{box-sizing:border-box}\nhtml,body{width:100%;height:100%;margin:0;background:transparent;overflow:hidden;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}\n#overlay{position:fixed;inset:0;background:transparent;pointer-events:none}\n\n#poll{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:10%;pointer-events:none}\n#poll.hidden{display:none}\n\n#pollCard{\n  width:100%;\n  height:100%;\n  display:flex;\n  flex-direction:column;\n  justify-content:center;\n  gap:clamp(10px,2.2vmin,18px);\n\n  padding:clamp(12px,3vmin,40px);\n  background:rgba(10,10,14,.82);\n  border:1px solid rgba(255,255,255,.10);\n  border-radius:clamp(12px,2.5vmin,20px);\n  box-shadow:0 12px 40px rgba(0,0,0,.42);\n\n  opacity:0;\n\n  --slide-x:clamp(24px,8vmin,120px);\n  --slide-y:clamp(18px,6vmin,90px);\n  --enter-ms:260ms;\n  --exit-ms:220ms;\n}\n\n#promptText{\n  width:100%;\n  text-align:center;\n  font-weight:900;\n  letter-spacing:.01em;\n  color:rgba(255,255,255,.95);\n  font-size:clamp(16px,3.8vmin,56px);\n  line-height:1.15;\n  white-space:pre-wrap;\n  word-break:break-word;\n}\n\n#pollGrid{\n  width:100%;\n  flex:1;\n  display:grid;\n  grid-template-columns:1fr auto 1fr;\n  align-items:center;\n  column-gap:clamp(16px,4vmin,56px);\n}\n\n.col{\n  display:flex;\n  flex-direction:column;\n  align-items:center;\n  justify-content:center;\n  gap:clamp(8px,2vmin,16px);\n  min-width:0;\n\n  padding:clamp(14px,3vmin,28px);\n  border-radius:clamp(10px,2vmin,16px);\n  border:1px solid rgba(255,255,255,.08);\n  background:rgba(255,255,255,.04);\n\n  transition:filter 160ms ease, background 160ms ease, border-color 160ms ease;\n}\n\n.sep{\n  width:clamp(2px,.4vmin,6px);\n  height:70%;\n  border-radius:999px;\n  background:rgba(255,255,255,.12);\n}\n\n.label{\n  font-weight:900;\n  text-transform:uppercase;\n  letter-spacing:.04em;\n  font-size:clamp(18px,4.8vmin,72px);\n  color:rgba(255,255,255,.92);\n  text-align:center;\n  white-space:nowrap;\n  overflow:hidden;\n  text-overflow:ellipsis;\n  max-width:100%;\n}\n\n.count{\n  font-weight:950;\n  font-variant-numeric:tabular-nums;\n  font-size:clamp(28px,10vmin,140px);\n  line-height:1;\n  color:rgba(255,255,255,.95);\n}\n\n#timerRow{display:flex;justify-content:center}\n#timeLeft{\n  font-weight:800;\n  font-variant-numeric:tabular-nums;\n  font-size:clamp(14px,3.2vmin,36px);\n  color:rgba(255,255,255,.78);\n  padding:clamp(6px,1.4vmin,12px) clamp(10px,2vmin,18px);\n  border-radius:999px;\n  border:1px solid rgba(255,255,255,.10);\n  background:rgba(255,255,255,.06);\n}\n\n.col.winner{background:rgba(60,255,120,.14);border-color:rgba(60,255,120,.30);filter:brightness(1.08)}\n.col.loser{filter:brightness(.88)}\n.col.tie{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.18);filter:brightness(1.02)}\n\n#poll.enter.fade #pollCard{animation:fadeIn var(--enter-ms) ease-out forwards}\n#poll.exit.fade #pollCard{animation:fadeOut var(--exit-ms) ease-in forwards}\n\n#poll.enter.slide_left #pollCard{animation:slideInLeft var(--enter-ms) cubic-bezier(.2,.8,.2,1) forwards}\n#poll.exit.slide_left #pollCard{animation:slideOutLeft var(--exit-ms) ease-in forwards}\n\n#poll.enter.slide_right #pollCard{animation:slideInRight var(--enter-ms) cubic-bezier(.2,.8,.2,1) forwards}\n#poll.exit.slide_right #pollCard{animation:slideOutRight var(--exit-ms) ease-in forwards}\n\n#poll.enter.slide_down #pollCard{animation:slideInDown var(--enter-ms) cubic-bezier(.2,.8,.2,1) forwards}\n#poll.exit.slide_down #pollCard{animation:slideOutDown var(--exit-ms) ease-in forwards}\n\n#poll.enter.slide_up #pollCard{animation:slideInUp var(--enter-ms) cubic-bezier(.2,.8,.2,1) forwards}\n#poll.exit.slide_up #pollCard{animation:slideOutUp var(--exit-ms) ease-in forwards}\n\n#poll.enter.scale_in #pollCard{animation:scaleIn var(--enter-ms) cubic-bezier(.2,.8,.2,1) forwards}\n#poll.exit.scale_in #pollCard{animation:scaleOut var(--exit-ms) ease-in forwards}\n\n#poll.enter.pop #pollCard{animation:popIn var(--enter-ms) cubic-bezier(.2,.9,.2,1.2) forwards}\n#poll.exit.pop #pollCard{animation:popOut var(--exit-ms) ease-in forwards}\n\n#poll.enter.zoom_slide #pollCard{animation:zoomSlideIn var(--enter-ms) cubic-bezier(.2,.8,.2,1) forwards}\n#poll.exit.zoom_slide #pollCard{animation:zoomSlideOut var(--exit-ms) ease-in forwards}\n\n#poll.enter.blur_fade #pollCard{animation:blurFadeIn var(--enter-ms) ease-out forwards}\n#poll.exit.blur_fade #pollCard{animation:blurFadeOut var(--exit-ms) ease-in forwards}\n\n#poll.enter.flip #pollCard{animation:flipIn var(--enter-ms) cubic-bezier(.2,.8,.2,1) forwards;transform-origin:center}\n#poll.exit.flip #pollCard{animation:flipOut var(--exit-ms) ease-in forwards;transform-origin:center}\n\n#poll.enter.bounce_down #pollCard{animation:bounceDownIn 420ms cubic-bezier(.2,.9,.2,1) forwards}\n#poll.exit.bounce_down #pollCard{animation:bounceDownOut var(--exit-ms) ease-in forwards}\n\n@keyframes fadeIn{from{opacity:0}to{opacity:1}}\n@keyframes fadeOut{from{opacity:1}to{opacity:0}}\n\n@keyframes slideInLeft{from{opacity:0;transform:translateX(calc(-1 * var(--slide-x)))}to{opacity:1;transform:translateX(0)}}\n@keyframes slideOutLeft{from{opacity:1;transform:translateX(0)}to{opacity:0;transform:translateX(calc(-1 * var(--slide-x)))}}\n\n@keyframes slideInRight{from{opacity:0;transform:translateX(var(--slide-x))}to{opacity:1;transform:translateX(0)}}\n@keyframes slideOutRight{from{opacity:1;transform:translateX(0)}to{opacity:0;transform:translateX(var(--slide-x))}}\n\n@keyframes slideInDown{from{opacity:0;transform:translateY(calc(-1 * var(--slide-y)))}to{opacity:1;transform:translateY(0)}}\n@keyframes slideOutDown{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(calc(-1 * var(--slide-y)))}}\n\n@keyframes slideInUp{from{opacity:0;transform:translateY(var(--slide-y))}to{opacity:1;transform:translateY(0)}}\n@keyframes slideOutUp{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(var(--slide-y))}}\n\n@keyframes scaleIn{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:scale(1)}}\n@keyframes scaleOut{from{opacity:1;transform:scale(1)}to{opacity:0;transform:scale(.96)}}\n\n@keyframes popIn{0%{opacity:0;transform:scale(.88)}60%{opacity:1;transform:scale(1.03)}100%{opacity:1;transform:scale(1)}}\n@keyframes popOut{from{opacity:1;transform:scale(1)}to{opacity:0;transform:scale(.98)}}\n\n@keyframes zoomSlideIn{from{opacity:0;transform:translateY(calc(-1 * var(--slide-y))) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}\n@keyframes zoomSlideOut{from{opacity:1;transform:translateY(0) scale(1)}to{opacity:0;transform:translateY(calc(-1 * var(--slide-y))) scale(.98)}}\n\n@keyframes blurFadeIn{from{opacity:0;filter:blur(8px)}to{opacity:1;filter:blur(0)}}\n@keyframes blurFadeOut{from{opacity:1;filter:blur(0)}to{opacity:0;filter:blur(8px)}}\n\n@keyframes flipIn{from{opacity:0;transform:rotateX(70deg)}to{opacity:1;transform:rotateX(0)}}\n@keyframes flipOut{from{opacity:1;transform:rotateX(0)}to{opacity:0;transform:rotateX(70deg)}}\n\n@keyframes bounceDownIn{0%{opacity:0;transform:translateY(calc(-1 * var(--slide-y)))}60%{opacity:1;transform:translateY(6px)}80%{opacity:1;transform:translateY(-3px)}100%{opacity:1;transform:translateY(0)}}\n@keyframes bounceDownOut{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(calc(-1 * var(--slide-y)))}}\n","scriptTag":"(() => {\n  const STATE_KEY = \"__twitchPollWidget\";\n  const prev = window[STATE_KEY];\n  if (prev && typeof prev.destroy === \"function\") prev.destroy();\n\n  const pollEl = document.getElementById(\"poll\");\n  const pollCardEl = document.getElementById(\"pollCard\");\n  const promptEl = document.getElementById(\"promptText\");\n  const k1LabelEl = document.getElementById(\"k1Label\");\n  const k2LabelEl = document.getElementById(\"k2Label\");\n  const k1CountEl = document.getElementById(\"k1Count\");\n  const k2CountEl = document.getElementById(\"k2Count\");\n  const k1ColEl = document.getElementById(\"k1Col\");\n  const k2ColEl = document.getElementById(\"k2Col\");\n  const timeLeftEl = document.getElementById(\"timeLeft\");\n\n  if (!pollEl || !pollCardEl || !promptEl || !k1LabelEl || !k2LabelEl || !k1CountEl || !k2CountEl || !k1ColEl || !k2ColEl || !timeLeftEl) return;\n\n  const CHANNEL_RAW = (typeof channel !== \"undefined\") ? channel : \"{channel}\";\n  const ENABLED_RAW = (typeof enabled !== \"undefined\") ? enabled : \"{enabled}\";\n  const PROMPT_RAW = (typeof prompt !== \"undefined\" && typeof prompt !== \"function\") ? prompt : \"{prompt}\";\n  const KEY1_RAW = (typeof keyword1 !== \"undefined\") ? keyword1 : \"{keyword1}\";\n  const KEY2_RAW = (typeof keyword2 !== \"undefined\") ? keyword2 : \"{keyword2}\";\n  const DUR_RAW = (typeof duration_in_seconds !== \"undefined\") ? duration_in_seconds : \"{duration_in_seconds}\";\n  const WIN_RAW = (typeof winning_duration_in_seconds !== \"undefined\") ? winning_duration_in_seconds : \"{winning_duration_in_seconds}\";\n  const ANIM_RAW = (typeof animation !== \"undefined\") ? animation : \"{animation}\";\n  const ANIM_MS_RAW = (typeof animation_ms !== \"undefined\") ? animation_ms : \"{animation_ms}\";\n  const ALLOW_REPEAT_RAW = (typeof allow_repeat_chatters !== \"undefined\") ? allow_repeat_chatters : \"{allow_repeat_chatters}\";\n\n  const asString = (v) => {\n    if (v == null) return \"\";\n    if (typeof v === \"function\") return \"\";\n    if (typeof v === \"string\") return v;\n    return String(v);\n  };\n\n  const isTemplate = (s) => {\n    const t = String(s || \"\").trim();\n    return t.startsWith(\"{\") && t.endsWith(\"}\");\n  };\n\n  const parseBool = (v, fallback) => {\n    if (typeof v === \"boolean\") return v;\n    if (typeof v === \"number\") return v !== 0;\n    const s = asString(v).trim().toLowerCase();\n    if (!s || isTemplate(s)) return fallback;\n    if (s === \"true\" || s === \"1\" || s === \"yes\" || s === \"on\") return true;\n    if (s === \"false\" || s === \"0\" || s === \"no\" || s === \"off\") return false;\n    return fallback;\n  };\n\n  const parseNum = (v, fallback) => {\n    if (typeof v === \"number\" && Number.isFinite(v)) return v;\n    const s = asString(v).trim();\n    if (!s || isTemplate(s)) return fallback;\n    const n = Number(s);\n    return Number.isFinite(n) ? n : fallback;\n  };\n\n  const parseStr = (v, fallback) => {\n    const s = asString(v).trim();\n    if (!s || isTemplate(s)) return fallback;\n    return s;\n  };\n\n  const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\\]\\\\]/g, \"\\\\$&\");\n\n  const CHANNEL = parseStr(CHANNEL_RAW, \"\");\n  const ENABLED = parseBool(ENABLED_RAW, false);\n  const PROMPT = parseStr(PROMPT_RAW, \"\");\n  const KEY1 = parseStr(KEY1_RAW, \"yes\");\n  const KEY2 = parseStr(KEY2_RAW, \"no\");\n  const DURATION_S = Math.max(1, Math.floor(parseNum(DUR_RAW, 30)));\n  const WIN_S = Math.max(1, Math.floor(parseNum(WIN_RAW, 5)));\n  const ANIM = parseStr(ANIM_RAW, \"slide_left\").toLowerCase();\n  const ANIM_MS = Math.max(120, Math.floor(parseNum(ANIM_MS_RAW, 260)));\n  const ALLOW_REPEAT = parseBool(ALLOW_REPEAT_RAW, false);\n\n  const exitMs = Math.max(120, Math.floor(ANIM_MS * 0.85));\n  pollCardEl.style.setProperty(\"--enter-ms\", `${ANIM_MS}ms`);\n  pollCardEl.style.setProperty(\"--exit-ms\", `${exitMs}ms`);\n\n  promptEl.textContent = PROMPT;\n  promptEl.style.display = PROMPT ? \"block\" : \"none\";\n\n  k1LabelEl.textContent = KEY1.toUpperCase();\n  k2LabelEl.textContent = KEY2.toUpperCase();\n\n  const k1Re = new RegExp(`\\\\b${escapeRegExp(KEY1)}\\\\b`, \"i\");\n  const k2Re = new RegExp(`\\\\b${escapeRegExp(KEY2)}\\\\b`, \"i\");\n\n  const clearAnimClasses = () => {\n    pollEl.classList.remove(\n      \"enter\",\"exit\",\n      \"fade\",\"slide_left\",\"slide_right\",\"slide_down\",\"slide_up\",\n      \"scale_in\",\"pop\",\"zoom_slide\",\"blur_fade\",\"flip\",\"bounce_down\"\n    );\n  };\n\n  const clearWinnerStyles = () => {\n    k1ColEl.classList.remove(\"winner\", \"loser\", \"tie\");\n    k2ColEl.classList.remove(\"winner\", \"loser\", \"tie\");\n  };\n\n  const setTimeText = (sLeft) => {\n    timeLeftEl.textContent = `${sLeft}s left...`;\n  };\n\n  const resetCounts = () => {\n    k1CountEl.textContent = \"0\";\n    k2CountEl.textContent = \"0\";\n    setTimeText(DURATION_S);\n    clearWinnerStyles();\n  };\n\n  let ws = null;\n  let pollActive = false;\n  let pollEnded = false;\n  let pollEndAt = 0;\n\n  let c1 = 0;\n  let c2 = 0;\n  const voters = new Set();\n\n  let tickTimer = 0;\n  let hideTimer = 0;\n  let exitTimer = 0;\n\n  const show = () => {\n    pollEl.classList.remove(\"hidden\");\n    pollEl.setAttribute(\"aria-hidden\", \"false\");\n    clearAnimClasses();\n    void pollEl.offsetWidth;\n    pollEl.classList.add(\"enter\", ANIM);\n  };\n\n  const hide = (afterHidden) => {\n    clearAnimClasses();\n    pollEl.classList.add(\"exit\", ANIM);\n    if (exitTimer) clearTimeout(exitTimer);\n    exitTimer = setTimeout(() => {\n      pollEl.classList.add(\"hidden\");\n      pollEl.setAttribute(\"aria-hidden\", \"true\");\n      pollEl.classList.remove(\"exit\", ANIM);\n      exitTimer = 0;\n      if (typeof afterHidden === \"function\") afterHidden();\n    }, exitMs);\n  };\n\n  const finishPoll = () => {\n    if (!pollActive || pollEnded) return;\n    pollActive = false;\n    pollEnded = true;\n\n    if (tickTimer) clearInterval(tickTimer);\n    tickTimer = 0;\n\n    clearWinnerStyles();\n\n    if (c1 === c2) {\n      k1ColEl.classList.add(\"tie\");\n      k2ColEl.classList.add(\"tie\");\n    } else if (c1 > c2) {\n      k1ColEl.classList.add(\"winner\");\n      k2ColEl.classList.add(\"loser\");\n    } else {\n      k2ColEl.classList.add(\"winner\");\n      k1ColEl.classList.add(\"loser\");\n    }\n\n    timeLeftEl.textContent = \"DONE\";\n\n    if (hideTimer) clearTimeout(hideTimer);\n    hideTimer = setTimeout(() => {\n      hide(() => {\n        c1 = 0;\n        c2 = 0;\n        voters.clear();\n        resetCounts();\n      });\n      hideTimer = 0;\n    }, WIN_S * 1000);\n  };\n\n  const startPoll = () => {\n    pollActive = true;\n    pollEnded = false;\n    pollEndAt = Date.now() + DURATION_S * 1000;\n\n    c1 = 0;\n    c2 = 0;\n    voters.clear();\n    resetCounts();\n    show();\n\n    if (tickTimer) clearInterval(tickTimer);\n    tickTimer = setInterval(() => {\n      const msLeft = pollEndAt - Date.now();\n      const sLeft = Math.max(0, Math.ceil(msLeft / 1000));\n      setTimeText(sLeft);\n      if (msLeft <= 0) finishPoll();\n    }, 200);\n  };\n\n  const unescapeTagValue = (v) => {\n    if (v == null) return \"\";\n    return String(v)\n      .replace(/\\\\s/g, \" \")\n      .replace(/\\\\:/g, \";\")\n      .replace(/\\\\r/g, \"\\r\")\n      .replace(/\\\\n/g, \"\\n\")\n      .replace(/\\\\\\\\/g, \"\\\\\");\n  };\n\n  const parseTags = (raw) => {\n    const out = {};\n    if (!raw) return out;\n    const parts = raw.split(\";\");\n    for (const part of parts) {\n      const eq = part.indexOf(\"=\");\n      if (eq === -1) continue;\n      const k = part.slice(0, eq);\n      const v = part.slice(eq + 1);\n      out[k] = unescapeTagValue(v);\n    }\n    return out;\n  };\n\n  const parseIrcLine = (line) => {\n    let rest = line;\n\n    let tags = {};\n    if (rest.startsWith(\"@\")) {\n      const sp = rest.indexOf(\" \");\n      if (sp === -1) return null;\n      tags = parseTags(rest.slice(1, sp));\n      rest = rest.slice(sp + 1);\n    }\n\n    let prefix = \"\";\n    if (rest.startsWith(\":\")) {\n      const sp = rest.indexOf(\" \");\n      if (sp === -1) return null;\n      prefix = rest.slice(1, sp);\n      rest = rest.slice(sp + 1);\n    }\n\n    let trailing = \"\";\n    const tIdx = rest.indexOf(\" :\");\n    if (tIdx !== -1) {\n      trailing = rest.slice(tIdx + 2);\n      rest = rest.slice(0, tIdx);\n    }\n\n    const parts = rest.split(\" \").filter(Boolean);\n    if (!parts.length) return null;\n\n    const command = parts[0];\n    const params = parts.slice(1);\n\n    return { tags, prefix, command, params, trailing };\n  };\n\n  const isPrivmsg = (m) => m && m.command === \"PRIVMSG\" && m.params && m.params.length >= 1;\n\n  const loginFromPrefix = (prefix) => {\n    const bang = prefix.indexOf(\"!\");\n    if (bang === -1) return prefix;\n    return prefix.slice(0, bang);\n  };\n\n  const handleVote = (m) => {\n    if (!pollActive || pollEnded) return;\n\n    const userLogin = loginFromPrefix(m.prefix || \"\").toLowerCase();\n    const text = String(m.trailing || \"\");\n\n    const hit1 = k1Re.test(text);\n    const hit2 = k2Re.test(text);\n    if ((hit1 && hit2) || (!hit1 && !hit2)) return;\n\n    if (!ALLOW_REPEAT) {\n      if (voters.has(userLogin)) return;\n      voters.add(userLogin);\n    }\n\n    if (hit1) c1++;\n    else c2++;\n\n    k1CountEl.textContent = String(c1);\n    k2CountEl.textContent = String(c2);\n  };\n\n  const connect = () => {\n    const ch = CHANNEL.replace(/^#/, \"\").toLowerCase();\n    if (!ch) return;\n\n    const nick = \"justinfan\" + Math.floor(Math.random() * 99999);\n    ws = new WebSocket(\"wss://irc-ws.chat.twitch.tv:443\");\n\n    ws.onopen = () => {\n      ws.send(\"CAP REQ :twitch.tv/tags twitch.tv/commands twitch.tv/membership\");\n      ws.send(\"PASS SCHMOOPIIE\");\n      ws.send(\"NICK \" + nick);\n      ws.send(\"JOIN #\" + ch);\n    };\n\n    ws.onmessage = (e) => {\n      const data = String(e.data || \"\");\n      const lines = data.split(\"\\r\\n\").filter(Boolean);\n\n      for (const line of lines) {\n        if (line.startsWith(\"PING\")) {\n          try { ws.send(\"PONG :tmi.twitch.tv\"); } catch {}\n          continue;\n        }\n\n        const msg = parseIrcLine(line);\n        if (!msg) continue;\n        if (isPrivmsg(msg)) handleVote(msg);\n      }\n    };\n\n    ws.onclose = () => {};\n    ws.onerror = () => {};\n  };\n\n  const destroy = () => {\n    if (tickTimer) clearInterval(tickTimer);\n    if (hideTimer) clearTimeout(hideTimer);\n    if (exitTimer) clearTimeout(exitTimer);\n    tickTimer = 0;\n    hideTimer = 0;\n    exitTimer = 0;\n\n    try { if (ws) ws.close(); } catch {}\n    ws = null;\n  };\n\n  window[STATE_KEY] = { destroy };\n\n  resetCounts();\n  connect();\n\n  if (ENABLED) startPoll();\n})();\n","variables":[{"variableName":"channel","variableType":1,"variableValue":"poglygg"},{"variableName":"prompt","variableType":1,"variableValue":"Should I do XYZ?"},{"variableName":"keyword1","variableType":1,"variableValue":"yes"},{"variableName":"keyword2","variableType":1,"variableValue":"no"},{"variableName":"allow_repeat_chatters","variableType":2,"variableValue":false},{"variableName":"duration_in_seconds","variableType":1,"variableValue":"10"},{"variableName":"winning_duration_in_seconds","variableType":1,"variableValue":"3"},{"variableName":"animation","variableType":1,"variableValue":"pop"},{"variableName":"animation_ms","variableType":1,"variableValue":"1000"},{"variableName":"enabled","variableType":3,"variableValue":false}]}

---

## Este repositório

Cada widget fica em sua própria pasta: `header.html`, `body.html`, `style.css`, `script.js` e `widget.json` (nome, tamanho e variáveis). `node build.mjs [pasta]` gera o `import.json` (o código para importar no Pogly) e um `preview.html` local (ignorado pelo git) com os valores padrão substituídos.

### Validação

Sempre rode `npm run validate` (ou `node build.mjs && node validate.mjs [pasta]`) antes de entregar um `import.json`. Na primeira vez, `npm install`. O script sai com código 1 e lista os erros se algo falhar. Ele checa:

- As regras do import do cloud.pogly.gg: o texto colado passa por `unescape()` antes do `JSON.parse`, então nenhuma sequência `%XX` ou `%uXXXX` pode aparecer no código. Os campos de texto têm que ser strings e `widgetWidth`/`widgetHeight` números positivos.
- Variáveis: nome válido e sem duplicata, tipo 1 a 12, `variableValue` no formato do tipo, live só nos tipos permitidos (botão sempre live), dropdown e multiselect com `variableOptions` e default dentro delas, lista e multiselect como string de array JSON, slider dentro do min/max, cor em hex. Toda variável declarada tem que ser usada como `{nome}` e toda `{nome}` usada tem que ser declarada.
- Nomes reservados: além de `is_overlay`, `widget_width` e `widget_height`, o cloud também reserva `channel_name` e `platform`.
- Se há variável live, o script precisa definir `onLiveVariableUpdate`.
- APIs proibidas: `eval`, `new Function`, `alert`/`confirm`/`prompt`, `window.parent`/`top`/`opener`, `document.domain`, `localStorage`/`sessionStorage`, `Math.random`, atribuição a `innerHTML`, `window.open`.
- Teste no Chrome (via Playwright, usa o Chrome instalado; troque com `PW_CHANNEL`): carrega o widget compilado, falha em qualquer erro de runtime ou de console e chama `onLiveVariableUpdate` para cada variável live com um valor de teste.

Fontes customizadas ficam no CDN `https://cdn.vicli.dev/fonts/` e são carregadas via `@font-face` no header.
