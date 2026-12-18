'use strict';
class Limiter {
  constructor(limit, label, maxQueue=512) { this.limit=limit; this.label=label; this.maxQueue=maxQueue; this.active=0; this.queue=[]; }
  run(task, signal) {
    return new Promise((resolve,reject)=>{
      if(signal?.aborted)return reject(Object.assign(new Error('Cancelled'),{code:'ABORT_ERR'}));
      if(this.queue.length>=this.maxQueue)return reject(Object.assign(new Error('Provider request queue is full'),{status:429,code:'QUEUE_FULL'}));
      const item={task,resolve,reject,signal,started:false};
      item.onAbort=()=>{if(!item.started){const i=this.queue.indexOf(item);if(i>=0)this.queue.splice(i,1);}reject(Object.assign(new Error('Cancelled'),{code:'ABORT_ERR'}));};
      signal?.addEventListener('abort',item.onAbort,{once:true});this.queue.push(item);this.pump();
    });
  }
  pump(){while(this.active<this.limit && this.queue.length){const item=this.queue.shift();if(item.signal?.aborted){item.signal.removeEventListener('abort',item.onAbort);continue;}item.started=true;this.active++;Promise.resolve().then(item.task).then(item.resolve,item.reject).finally(()=>{item.signal?.removeEventListener('abort',item.onAbort);this.active--;this.pump();});}}
}
class ProviderPool {
  constructor(globalLimit=8,perProviderLimit=2,maxQueue=512){this.global=new Limiter(globalLimit,'global',maxQueue);this.maxQueue=maxQueue;this.perProviderLimit=perProviderLimit;this.providers=new Map();}
  limiter(host){if(!this.providers.has(host))this.providers.set(host,new Limiter(this.perProviderLimit,host,this.maxQueue));return this.providers.get(host);}
  // Waiting for one host never occupies a global execution slot.
  run(host,task,signal){return this.limiter(host).run(()=>this.global.run(task,signal),signal);}
}
module.exports={Limiter,ProviderPool};
