import { readFile, writeFile } from 'node:fs/promises';

// Ship a ready-to-use classic script alongside the original ES module.
// Only maintain src/bokeh.js; this output also works from a file:// URL.
const source = await readFile(new URL('../src/bokeh.js', import.meta.url), 'utf8');
const classic = source.replace('export class Bokeh', 'class Bokeh').replace('\nexport default Bokeh;', '\nglobalThis.Bokeh = Bokeh;');
await writeFile(new URL('../bokeh.js', import.meta.url), `/*! bokeh-light v1.0.0 | MIT License */\n(() => {\n'use strict';\n${classic}\n})();\n`);
console.log('Built bokeh.js — ready for a script tag, no server needed.');
