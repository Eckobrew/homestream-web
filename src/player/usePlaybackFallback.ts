'use client';
import { useCallback, useEffect, useRef } from 'react';
import { negotiatePlayback, type Delivery, type QualityMode } from './transport';
export function usePlaybackFallback(itemId: string | undefined, versionId?: string, audioIndex?: number, quality?: QualityMode, playbackSessionId?: string) {
 const generation=useRef(0);const controllers=useRef(new Set<AbortController>());
 useEffect(()=>{generation.current++;const pending=controllers.current;return()=>{generation.current++;for(const controller of pending)controller.abort();pending.clear();};},[itemId,versionId,audioIndex,quality,playbackSessionId]);
 return useCallback(async(callbacks:{position?:number;ready:(delivery:Delivery)=>void;failed:()=>void;finished:()=>void})=>{
   if(!itemId)return;
   const current=generation.current;const controller=new AbortController();controllers.current.add(controller);
   try{const delivery=await negotiatePlayback(itemId,mime=>document.createElement('video').canPlayType(mime),controller.signal,true,versionId,audioIndex,undefined,quality,playbackSessionId,callbacks.position);if(!controller.signal.aborted&&current===generation.current)callbacks.ready(delivery);}
   catch{if(!controller.signal.aborted&&current===generation.current)callbacks.failed();}
   finally{controllers.current.delete(controller);if(!controller.signal.aborted&&current===generation.current)callbacks.finished();}
 },[itemId,versionId,audioIndex,quality,playbackSessionId]);
}
