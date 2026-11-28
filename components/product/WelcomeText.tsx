"use client";
import { useLayoutEffect, useSyncExternalStore } from 'react';
import type { WelcomeAnimation } from '@/lib/welcome-animation';

export function WelcomeText({animation}:{animation:WelcomeAnimation}) {
  const visible=useSyncExternalStore(animation.subscribe,animation.getSnapshot,animation.getServerSnapshot);
  useLayoutEffect(()=>{
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>{if(motion.matches)animation.complete();else animation.start();};
    update();motion.addEventListener('change',update);
    // The provider owns the timer. Switching views must not restart animation.
    return()=>motion.removeEventListener('change',update);
  },[animation]);
  return <>{visible}</>;
}
