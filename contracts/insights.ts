export type Evidence = Readonly<{ localDate:string; slot:number; energy?:number; done:number; known:number }>;
export type Suggestion = Readonly<{ id:string; reason:string; sampleCount:number; action:'move'|'shrink'|'hold'; slot?:number }>;
export interface InsightProvider { readonly kind:'local'|'opt-in'; suggest(input:readonly Evidence[]):Promise<readonly Suggestion[]> }
export const local:InsightProvider={kind:'local',async suggest(rows){const known=rows.filter(r=>r.known>0);return known.length>=5 && known.slice(-5).every(r=>r.done===0)?[{id:'ease-'+known[known.length-1].localDate,reason:'Five recorded opportunities without completion. Try a smaller step?',sampleCount:5,action:'shrink'}]:[];}};
