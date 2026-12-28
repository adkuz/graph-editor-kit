import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
await build({entryPoints:['app.jsx'],bundle:true,minify:true,legalComments:'inline',loader:{'.pg':'text'},outfile:'dist/app.js'});
const css=await readFile('dist/app.css','utf8');
const js=(await readFile('dist/app.js','utf8')).replaceAll('</script','<\\/script');
const html='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Редактор графа</title><style>'+css+'</style><div id="root"></div><script>'+js+'</script></html>';
await writeFile('graph-demo.html',html);
