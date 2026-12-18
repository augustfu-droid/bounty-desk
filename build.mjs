import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
const out = await build({entryPoints:['app.jsx'], write:false, bundle:true, platform:'browser', minify:true,
  legalComments:'inline', define:{'process.env.NODE_ENV':'"production"'},metafile:true,charset:'utf8', target:['es2022']});
const js=out.outputFiles[0].text.replace(/<\/script/gi,'<\\/script').trimEnd();
const css=(await readFile('style.css','utf8')).trim();
const sig=createHash('sha256').update(js).digest('base64');
const title='Bounty Desk';
const html='<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src https://api.github.com; script-src \'sha256-'+sig+'\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
  '<title>'+title+'</title><style>'+css+'</style></head><body><div id="app"><noscript>JavaScript is required to compare these issues.</noscript></div><script>'+js+'</script></body></html>';
if(/(?:[a-z]:[\\/]users[\\/]|[a-z]:[\\/]chatgpt|monid_live_|sourceMappingURL=)/i.test(html))throw Error('Non-portable output');
const packages=new Set(Object.keys(out.metafile.inputs).map(s=>s.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean));
let notices='';
for(const name of [...packages].sort()){
  const dir='node_modules/'+name+'/';
  const license=(await readdir(dir)).find(n=>/^licen[cs]e(?:\.txt|\.md)?$/i.test(n));
  if(!license)throw Error('Check license for '+name);
  const pkg=JSON.parse(await readFile(dir+'package.json','utf8'));
  notices+=name+' '+pkg.version+'\n'+await readFile(dir+license,'utf8')+'\n\n';
}
await writeFile('THIRD-PARTY.txt',notices);
await writeFile('Bounty-Desk.html',html);
console.log('Standalone app',Buffer.byteLength(html),'bytes. Dependencies:',[...packages].join(', '));
