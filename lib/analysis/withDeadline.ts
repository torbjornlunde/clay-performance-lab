/** Cancel optional enrichment on timeout, supersession or unmount. Local evidence never waits for it. */
export async function withDeadline<T>(operation:(signal:AbortSignal)=>Promise<T>,milliseconds:number,signal?:AbortSignal):Promise<T> {
  const controller=new AbortController();
  const cancel=()=>controller.abort(new Error("Optional context cancelled"));
  if(signal?.aborted) throw new Error("Optional context cancelled");
  signal?.addEventListener("abort",cancel,{once:true});
  const timer=setTimeout(()=>controller.abort(new Error("Optional context timed out")),milliseconds);
  try {
    const stopped=new Promise<never>((_,reject)=>controller.signal.addEventListener("abort",()=>reject(controller.signal.reason),{once:true}));
    return await Promise.race([Promise.resolve().then(()=>operation(controller.signal)),stopped]);
  } finally { clearTimeout(timer); signal?.removeEventListener("abort",cancel); }
}
