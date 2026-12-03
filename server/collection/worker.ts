import type {Pool} from 'pg';
import {createCollectionService,collectionLimits} from './service';

/** Durable queue uses the existing database and a single local decoder.
 * No separate worker service, broker, AI call or in-memory job list is needed. */
export function startCollectionWorker(pool:Pool,{intervalMs=1500,env=process.env,onError=()=>console.warn('Collection background processing will retry after database interruption.')}:{intervalMs?:number;env?:NodeJS.ProcessEnv;onError?:()=>void}={}){
  const service=createCollectionService(pool,collectionLimits(env));
  let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,running:Promise<void>|undefined;
  async function poll(){
    // Bound a polling turn even if a concurrent change prevents a candidate
    // from being claimed; always yield before looking at more than eight jobs.
    try{for(let count=0;count<8&&!stopped;count++)if(!await service.processNext())break;}
    catch{onError();}
    finally{if(!stopped){timer=setTimeout(kick,intervalMs);timer.unref();}}
  }
  function kick(){if(stopped)return;running=poll();}
  kick();
  return{stop:async()=>{stopped=true;if(timer)clearTimeout(timer);await running;}};
}
