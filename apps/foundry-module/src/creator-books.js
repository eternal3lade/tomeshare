// Never collapse catalog identities: grants, drafts and dependencies use exact UUIDs.
export function classify(rows){
 const books=new Set(rows.map(r=>r.book));
 for(const row of rows){
 if(row.requires.some(id=>!books.has(id)))row.blocked="Missing required book. Ask the GM to import and share it.";
 // Keepers, printed p.139: Elven culture first; the calling is post-10.
 if(row.type==='class' && /^elf[-‐‑ ]lord(s)?$/i.test(row.name.trim()))row.blocked="Requires an Elven culture and character level 11 or higher.";
 }
 const groups=new Map();
 for(const row of rows){
 const key=JSON.stringify([row.type,row.name.trim().toLowerCase()]);
 if(!groups.has(key))groups.set(key,[]);
 groups.get(key).push(row);
 }
 for(const group of groups.values()) for(const row of group){
 const peers=group.filter(other=>other!==row && other.hash && row.hash);
 row.duplicate=peers.some(other=>other.hash===row.hash);
 row.revision=peers.some(other=>other.hash!==row.hash);
 }
 return rows.sort((a,b)=>a.name.localeCompare(b.name)||a.uuid.localeCompare(b.uuid));
}

export function version(row){return JSON.stringify([row.uuid,row.book,row.entry,row.type,row.name,row.hash,row.mapper,row.patron,row.requires]);}
export function available(rows){return rows.filter(r=>!r.blocked&&!r.patron);}
export function patrons(rows){return rows.filter(r=>r.patron===true&&!r.blocked);}
