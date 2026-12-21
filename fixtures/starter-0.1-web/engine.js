(function(root){
function mins(s){if(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s))throw Error('Use HH:MM');return +s.slice(0,2)*60 + +s.slice(3)}
function fmt(n){return ('0'+Math.floor(n/60)%24).slice(-2)+':'+('0'+n%60).slice(-2)}
function plan(x){var t=Math.max(mins(x.wake),mins(x.from)),end=mins(x.end),a=[],left=[],i,n=Number(x.n),student=x.role==='Student';if(n<0||n>40||n%1!==0||!isFinite(n))throw Error('Choose 0–40 sessions');
function put(label,d){if(t+d>end){left.push(label);return false}a.push({label:label,time:fmt(t),duration:d,done:false});t+=d;return true}
if(x.mode==='Recovery'){put('Rest and basic care',5);return {tasks:a,left:left,reason:'Recovery first'}}
if(x.mode==='Travel'){put('Portable review',5);if(n)left.push(n+' sessions need another window');return {tasks:a,left:left,reason:'Travel: portable only'}}
if(x.mode==='No motivation')put('Just start, then decide',5);
if(student&&n)t=Math.max(t,735);
var length=student?120:45,extra=student?30:10;
if(!n)put('Optional review or reading',10);
for(i=1;i<=n;i++){if(t+length+extra>end){left.push((n-i+1)+' sessions + follow-up');break}put((student?'Class ':x.role+' focus ')+i,length);if(student){put('Recall '+i,5);put('DPP '+i,25)}else put('Break '+i,10);if(i===1&&n>1)put('Meal / rest',35)}
if(n<4&&x.mode==='Normal'&&!left.length)put('Walk or stretch',10);
return {tasks:a,left:left,reason:n>=4?'Heavy day: essentials only':x.mode+' · available window'} }
root.DF={plan:plan,mins:mins,fmt:fmt};})(typeof module==='object'?module.exports:window);
