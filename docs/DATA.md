# Target schema v1 (not starter format)
IDs are opaque strings. Store UTC instant, IANA zone, local date, revision and created/updated timestamps. Minutes are integers, quality optional 1–5, energy optional 1–10.
profile(id,roles,effort,zone,sleepNeed,wakeStart,wakeGoal,startDate,locale)
preference(key,value,revision); goal(id,title,weight,state); template(id,weekdays,start,end,kind,locked)
checkin(date,wakeAt,bedAt,quality,energy,mood,condition,context,available,sessionCount)
plan(id,date,revision,inputHash,ruleVersion); block(id,planId,taskKey,start,end,locked,parentId,reason)
habit(id,label,unit,direction,start,target,current,speed,micro,anchor,frequency,archivedAt)
event(id,taskKey,habitId,localDate,occurredAt,recordedAt,status,value,unit,source,revision)
journal(date,fields,plannedBed,carryIds); suggestion(id,evidence,decision,expiresAt); change(id,date,reason,before,after)
Unique plan(date,revision), event(id), journal(date). Index events by (localDate,taskKey) and (habitId,localDate). Do not join private journal into analytics. Unknown is absence of evidence. Validate foreign keys before atomic restore. Backups: format, version, exportedAt, zone, collections. Starter exports use v:1, theme, days; migrate as separate format, never imply planned duration was actual.
