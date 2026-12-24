import {copyFileSync,existsSync} from 'node:fs'
for (const p of ['frontend','backend']) {
 const path='plugins/'+p+'/'
 copyFileSync('LICENSE',path+'LICENSE')
 if(existsSync(path+'src/style.css'))copyFileSync(path+'src/style.css',path+'dist/style.css')
}
