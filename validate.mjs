import { readFileSync, readdirSync, existsSync } from "node:fs";

const SYSTEM = ["is_overlay", "widget_width", "widget_height", "channel_name", "platform"];
const LIVE_OK = [1, 2, 4, 6, 7, 8, 9, 10, 11, 12];
const BANNED = [
  [/\beval\s*\(/, "eval()"],
  [/new\s+Function\s*\(/, "new Function()"],
  [/\b(alert|confirm|prompt)\s*\(/, "dialog (alert/confirm/prompt)"],
  [/window\.(parent|top|opener)\b|document\.domain/, "parent frame access"],
  [/\b(localStorage|sessionStorage)\b/, "browser storage"],
  [/Math\.random\s*\(/, "Math.random()"],
  [/\.innerHTML\s*=/, "innerHTML assignment"],
  [/window\.open\s*\(/, "window.open()"],
];

const dirs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(".").filter((d) => existsSync(`${d}/import.json`));
let failed = false;

for (const d of dirs) {
  const errors = [];
  const raw = readFileSync(`${d}/import.json`, "utf8");
  let w;
  try {
    // cloud.pogly.gg runs unescape() on the pasted text before JSON.parse
    w = JSON.parse(unescape(raw));
  } catch (e) {
    errors.push(`JSON does not parse after unescape(): ${e.message}`);
  }

  if (w) {
    if (unescape(raw) !== raw) errors.push("unescape() changes the text: a %XX or %uXXXX sequence will be decoded on import");
    for (const k of ["widgetName", "headerTag", "bodyTag", "styleTag", "scriptTag"]) if (typeof w[k] !== "string") errors.push(`${k} must be a string`);
    for (const k of ["widgetWidth", "widgetHeight"]) if (typeof w[k] !== "number" || !(w[k] > 0)) errors.push(`${k} must be a positive number`);
    if (!Array.isArray(w.variables)) errors.push("variables must be an array");

    const code = [w.headerTag, w.bodyTag, w.styleTag, w.scriptTag].join("\n");
    const vars = w.variables || [];
    const names = vars.map((v) => v.variableName);
    const used = new Set([...code.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map((m) => m[1]));

    for (const v of vars) {
      const n = v.variableName;
      if (typeof n !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) errors.push(`bad variableName: ${JSON.stringify(n)}`);
      if (SYSTEM.includes(n)) errors.push(`${n} is a reserved system variable`);
      if (names.indexOf(n) !== names.lastIndexOf(n)) errors.push(`${n} is declared twice`);
      if (!Number.isInteger(v.variableType) || v.variableType < 1 || v.variableType > 12) errors.push(`${n}: variableType must be 1-12`);
      if ([2, 3].includes(v.variableType) ? ![true, false, "true", "false"].includes(v.variableValue) : v.variableType === 12 ? !(typeof v.variableValue === "string" || Array.isArray(v.variableValue)) : typeof v.variableValue !== "string") errors.push(`${n}: wrong variableValue type for variableType ${v.variableType}`);
      for (const k of ["variableLive", "variableHideInDetails"]) if (k in v && typeof v[k] !== "boolean") errors.push(`${n}: ${k} must be a boolean`);
      if ("variableDescription" in v && typeof v.variableDescription !== "string") errors.push(`${n}: variableDescription must be a string`);
      if (v.variableLive && !LIVE_OK.includes(v.variableType)) errors.push(`${n}: type ${v.variableType} cannot be live`);
      if (v.variableType === 6 && !v.variableLive) errors.push(`${n}: buttons must set variableLive: true`);
      if ([8, 12].includes(v.variableType) && !(Array.isArray(v.variableOptions) && v.variableOptions.length)) errors.push(`${n}: needs variableOptions`);
      if (v.variableType === 8 && v.variableValue !== "" && !v.variableOptions?.includes(v.variableValue)) errors.push(`${n}: default "${v.variableValue}" is not in variableOptions`);
      if ([11, 12].includes(v.variableType)) {
        try { if (!Array.isArray(JSON.parse(v.variableValue))) throw 0; } catch { errors.push(`${n}: variableValue must be a JSON array string`); }
      }
      if (v.variableType === 7) {
        const [min, max, val] = [v.variableMin ?? 0, v.variableMax ?? 100, Number(v.variableValue)];
        if (!(val >= min && val <= max)) errors.push(`${n}: slider value ${v.variableValue} outside ${min}-${max}`);
      }
      if (v.variableType === 4 && !/^#[0-9a-f]{3,8}$/i.test(v.variableValue)) errors.push(`${n}: color must be a hex code`);
      if (!used.has(n) && v.variableType !== 6) errors.push(`${n} is declared but never used as {${n}}`);
    }
    for (const u of used) if (!names.includes(u) && !SYSTEM.includes(u)) errors.push(`{${u}} is used but not declared`);
    if (vars.some((v) => v.variableLive) && !/function\s+onLiveVariableUpdate\s*\(/.test(w.scriptTag)) errors.push("has live variables but no onLiveVariableUpdate()");
    for (const [re, label] of BANNED) if (re.test(code)) errors.push(`forbidden: ${label}`);

    if (!errors.length) errors.push(...(await runtimeCheck(w)));
  }

  failed ||= errors.length > 0;
  console.log(errors.length ? `FAIL ${d}\n  - ${errors.join("\n  - ")}` : `ok   ${d}`);
}
process.exit(failed ? 1 : 0);

async function runtimeCheck(w) {
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    return [];
  }
  const values = Object.fromEntries(w.variables.map((v) => [v.variableName, String(v.variableValue)]));
  Object.assign(values, { is_overlay: "true", widget_width: String(w.widgetWidth), widget_height: String(w.widgetHeight) });
  const fill = (s) => Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), s);
  const html = `<!DOCTYPE html><html><head>${fill(w.headerTag)}<style>${fill(w.styleTag)}</style></head><body>${fill(w.bodyTag)}<script>${fill(w.scriptTag)}</script></body></html>`;

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const page = await browser.newPage({ viewport: { width: w.widgetWidth, height: w.widgetHeight } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`runtime error: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console error: ${m.text()}`));
  await page.setContent(html, { waitUntil: "load" });

  for (const v of w.variables.filter((v) => v.variableLive)) {
    const value = v.variableType === 8 ? v.variableOptions.at(-1) : v.variableType === 4 ? "#123456" : v.variableType === 7 ? String(v.variableMax ?? 100) : String(v.variableValue);
    const err = await page.evaluate(([n, val]) => { try { onLiveVariableUpdate(n, val); } catch (e) { return e.message; } }, [v.variableName, value]);
    if (err) errors.push(`onLiveVariableUpdate("${v.variableName}") throws: ${err}`);
  }
  await page.waitForTimeout(500);
  await browser.close();
  return errors;
}
