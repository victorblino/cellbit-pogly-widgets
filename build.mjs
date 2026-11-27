import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";

const dirs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(".").filter((d) => existsSync(`${d}/widget.json`));
const read = (d, f) => (existsSync(`${d}/${f}`) ? readFileSync(`${d}/${f}`, "utf8").trim() : "");

for (const d of dirs) {
  const meta = JSON.parse(read(d, "widget.json"));
  const { variables, ...rest } = meta;
  const widget = { ...rest, headerTag: read(d, "header.html"), bodyTag: read(d, "body.html"), styleTag: read(d, "style.css"), scriptTag: read(d, "script.js"), variables };
  writeFileSync(`${d}/import.json`, JSON.stringify(widget));

  const vars = { ...Object.fromEntries(variables.map((v) => [v.variableName, String(v.variableValue)])), is_overlay: "false", widget_width: meta.widgetWidth, widget_height: meta.widgetHeight };
  const fill = (s) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), s);
  const doc = `<!DOCTYPE html><html><head>${fill(widget.headerTag)}<style>${fill(widget.styleTag)}</style></head><body>${fill(widget.bodyTag)}<script>${fill(widget.scriptTag)}</script></body></html>`;
  writeFileSync(`${d}/preview.html`, `<!DOCTYPE html><body style="margin:0;padding:40px;background:#444"><iframe style="border:0;width:${meta.widgetWidth}px;height:${meta.widgetHeight}px" srcdoc="${doc.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe></body>`);
  console.log(`${d}/import.json`);
}
