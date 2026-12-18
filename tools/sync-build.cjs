'use strict';
// Generates the few static build labels from the manifest. Run after changing it.
const fs=require('node:fs'),path=require('node:path');const root=path.join(__dirname,'..'),build=require('../build-version.json');
if(!/^\d+\.\d+\.\d+$/.test(build.version)||!/^\d{4}-\d\d-\d\d$/.test(build.releaseDate)||!build.buildId)throw Error('Invalid manifest');
function replace(file,pattern,value){const p=path.join(root,file),s=fs.readFileSync(p,'utf8');if(!pattern.test(s))throw Error('Build label not found: '+file);fs.writeFileSync(p,s.replace(pattern,value));}
replace('frontend/engine/core-transport.js',/__lattice_env\.VERSION = "[^"]+";/,`__lattice_env.VERSION = "${build.version}";`);
replace('README.md',/^Version \d+\.\d+\.\d+/m,`Version ${build.version}`);
replace('lattice.html',/Starting Lattice \d+\.\d+\.\d+ on /,`Starting Lattice ${build.version} on `);
replace('shared/provider-adapters.js',/Lattice-RedditAdapter\/\d+\.\d+\.\d+ /,`Lattice-RedditAdapter/${build.version} `);
replace('README.md',/identifies this build as version `\d+\.\d+\.\d+`/,'identifies this build as version `'+build.version+'`');
replace('README.md',/exported results carry `appVersion: \d+\.\d+\.\d+`/,'exported results carry `appVersion: '+build.version+'`');
replace('START HERE.txt',/^LATTICE — VERSION \d+\.\d+\.\d+$/m,`LATTICE — VERSION ${build.version}`);
console.log('Build labels updated:',build.version,build.buildId);
