import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
const files = [
 ['public/tracking/face_landmarker.task',3758596,'64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff','https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'],
 ['public/tracking/hand_landmarker.task',7819105,'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1','https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'],
 ['public/wasm/vision_wasm_module_internal.wasm',13793942,'9551169cf8ba633aef26ce709ec4fc9084540b119706440f66ce8f967418cf1a','node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.wasm'],
];
const valid=(b,n,h)=>b.length===n && createHash('sha256').update(b).digest('hex')===h;
for (const [path,bytes,hash,source] of files) {
 let current; try { current=await readFile(path); } catch {}
 if(current && valid(current,bytes,hash)) continue;
 await mkdir(dirname(path),{recursive:true});
 const data=source.startsWith('https:') ? execFileSync('curl',['--fail','--silent','--show-error','--location','--retry','3','--max-time','120',source],{maxBuffer:30*1024*1024}) : await readFile(source);
 if(!valid(data,bytes,hash)) throw new Error('Tracking asset integrity mismatch: '+path);
 await writeFile(path,data);
 console.log('Verified',path);
}
