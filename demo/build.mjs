import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";

await build({
  entryPoints: ["app.jsx"],
  bundle: true,
  minify: true,
  legalComments: "inline",
  loader: { ".pg": "text" },
  jsx: "automatic",
  outfile: "dist/app.js",
});
const css = await readFile("dist/app.css", "utf8");

const js = (await readFile("dist/app.js", "utf8")).replaceAll(
  "</script",
  "<\\/script",
);

const template = await readFile("template.html", "utf8");

const html = template
  .replace("/* GRAPH_EDITOR_CSS */", () => css)
  .replace("/* GRAPH_EDITOR_JS */", () => js);
await writeFile("graph-demo.html", html);
