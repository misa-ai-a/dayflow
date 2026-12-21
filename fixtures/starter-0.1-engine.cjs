const assert=require('node:assert/strict'),df=require('./starter-0.1-engine.js').DF;
const base={wake:'07:00',from:'08:00',end:'22:00',role:'Student',mode:'Normal',n:2};
assert.equal(df.plan(base).tasks[0].time,'12:15');
assert.equal(df.plan({...base,mode:'Recovery'}).tasks.length,1);
assert.ok(df.plan({...base,n:4}).left.length);
assert.throws(()=>df.plan({...base,n:-1}));
for(let n=0;n<=40;n++){const x={...base,n};const r=df.plan(x);assert.deepEqual(r,df.plan(x));let t=480;for(const b of r.tasks){assert.ok(df.mins(b.time)>=t);t=df.mins(b.time)+b.duration;assert.ok(t<=1320)}}
console.log('Starter engine checks passed');
