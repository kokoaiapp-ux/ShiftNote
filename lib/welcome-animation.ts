// Frontend presentation store. Word ticks notify only the welcome text, not the
// product provider, conversation, recorder, or persistence effects.
export function createWelcomeAnimation(text:string,generation:number) {
  const words=text.match(/\S+\s*/g)||[];
  const prefixes=words.map((_,index)=>words.slice(0,index+1).join(''));
  let count=Math.min(1,words.length);
  let timer:ReturnType<typeof setTimeout>|undefined;
  const listeners=new Set<()=>void>();
  const notify=()=>listeners.forEach(listener=>listener());
  const dispose=()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined;};
  const start=()=>{
    if(timer!==undefined||count>=words.length)return;
    timer=setTimeout(()=>{timer=undefined;count++;notify();start();},50);
  };
  return {
    generation,
    subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},
    getSnapshot:()=>prefixes[count-1]||'',
    getServerSnapshot:()=>prefixes[0]||'',
    start,
    complete:()=>{dispose();if(count<words.length){count=words.length;notify();}},
    dispose,
  };
}
export type WelcomeAnimation=ReturnType<typeof createWelcomeAnimation>;
