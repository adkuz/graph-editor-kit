import { build } from "esbuild";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

await build({
  entryPoints: ["app.tsx"],
  bundle: true,
  minify: true,
  legalComments: "inline",
  loader: { ".pg": "text" },
  jsx: "automatic",
  outfile: "dist/app.js",
});
await mkdir("assets", { recursive: true });
await copyFile("dist/app.css", "assets/styles.css");

const js = (await readFile("dist/app.js", "utf8")).replaceAll(
  "</script",
  "<\\/script",
);

const template = await readFile("template.html", "utf8");

const html = template.replace("/* GRAPH_EDITOR_JS */", () => js);
await writeFile("graph-demo.html", html);
