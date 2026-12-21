import * as esbuild from 'esbuild';
import fs from 'fs';
const src=new URL('.', import.meta.url).pathname.replace(/\/$/,'');
const r=await esbuild.build({entryPoints:[src+'/main.js'],bundle:true,minify:true,format:'iife',write:false,target:'es2019',nodePaths:[process.cwd()+'/node_modules'],legalComments:'none'});
let js=r.outputFiles[0].text; if(js.includes('</script')) js=js.replaceAll('</script','<\\/script');
const html=fs.readFileSync(src+'/index.html','utf8').replace('/*BUNDLE*/',()=>js);
fs.writeFileSync(new URL('../index.html', import.meta.url).pathname,html);
console.log('ok',(html.length/1024).toFixed(0)+' KB');
