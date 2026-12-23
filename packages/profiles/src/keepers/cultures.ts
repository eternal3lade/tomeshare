import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { Flow } from "../flow.js";
import { assembleHeroicCultures, type AssembleOpts } from "../lotr-core/assemble.js";
import { parseBackgroundLabels } from "../lotr-core/backgrounds.js";
import { toDisplayName } from "../text.js";

function clean(text:string){return text.replace(/\s+-\s+(?=[a-z])/g,"").replace(/-\s+/g,"-").replace(/\s+\./g,".").replace(/\s+/g," ").trim()}
function title(text:string){return toDisplayName(text).replace(/ (Of|The) /g,w=>w.toLowerCase()).replace(/-([A-Z])/g,w=>w.toLowerCase())}
function background(text:string,page:number,culture:string,o:AssembleOpts):ContentEntry|undefined {
 const lead=/^([A-Z][A-Z -]+?) (?=[A-Z][a-z]|[AI] [a-z])/.exec(text);
 if(!lead)return;
 const name=title(lead[1]!);
 const b=parseBackgroundLabels(text.slice(lead[0].length).replace("Tool Proficiencies:","Tool Proficiency:"));
 if(!b.skillProficiencies||!b.toolProficiency||!b.distinctiveFeatures)return;
 return {kind:"background",id:stableId(o.fingerprint,"background",name),name,summary:[],body:[{type:"paragraph",text:b.text},{type:"definition",term:"Distinctive Features",text:b.distinctiveFeatures}],skillProficiencies:b.skillProficiencies.split(/,\s*/),toolProficiencies:[b.toolProficiency.replace(/ -$/,"")],features:[],relationships:[],tags:["backgrounds","keepers-elven-rings"],provenance:{book:{fingerprint:o.fingerprint,title:o.bookTitle,edition:o.edition},pages:[{start:page}],sectionPath:[culture,"Backgrounds",name]},warnings:[],links:[],automation:{enabled:false,payload:[]}};
}
// Keep the printed trait names on feature items; normalize grant syntax for mapCulture.
function traitsOf(text:string){
 const leads=[...text.matchAll(/(Ability Score Increase|High-elven Lore|Fading Years of the Eldar|Skilled in Words and Craft|Extra Language|Silvan Folk|Standard of Living)\./g)];
 return leads.map((m,i)=>({lead:m[1]!,text:text.slice(m.index!+m[0].length,leads[i+1]?.index).trim()}));
}
export function cultures(flow:Flow,o:AssembleOpts):ContentEntry[]{
 const out:ContentEntry[]=[];
 for(const [name,start,end] of [["High Elves",136,139],["Wood-elves",139,141]] as const){
 const rows=flow.flow.filter(p=>p.page>=start&&p.page<=end).flatMap(p=>p.blocks.map(b=>({page:p.page,text:clean(b.text),kind:b.kind})));
 const anchor=rows.findIndex(r=>r.kind==="heading"&&r.text===name);
 if(anchor<0)continue;
 const backgrounds:ContentEntry[]=[];
 const sections=new Map<string,string[]>();let mode="intro";
 for(const {page,text} of rows.slice(anchor+1)){
 if(text==="Wood-elves")break;
 const key=text.replace(/\s/g,"").toLowerCase();
 if(["description","typicalnames","culturaltraits","backgrounds"].includes(key)||key.startsWith("virtuesof")){mode=key;continue;}
 if(mode==="backgrounds"){const bg=background(text,page,name,o);if(bg)backgrounds.push(bg);continue;}
 if(!sections.has(mode))sections.set(mode,[]);
 sections.get(mode)!.push(text);
 }
 const section=(key:string)=>sections.get(key)?.join(" ")??"";
 const traits=traitsOf(section("culturaltraits"));
 const features=traits.filter(t=>!["Ability Score Increase","Standard of Living"].includes(t.lead)).map(t=>({name:t.lead,text:t.text}));
 const entries=assembleHeroicCultures({warnings:[],stats:{cultures:1},cultures:[{name,intro:section("intro"),description:section("description"),typicalNames:section("typicalnames"),quotes:[],traits:traits.map(t=>({lead:t.lead==="Extra Language"?"Languages":t.lead,text:t.text.replace(", and another ability score of your choice increases by 1.",". Then, increase one ability score of your choice by 1.").replace("with one of the artisan","with the artisan")})),features,backgrounds:[],pages:[...new Set(rows.map(r=>r.page))],warnings:[]}]},o);
 for(const e of entries){e.tags=e.tags.map(tag=>tag==="lotr-core"?"keepers-elven-rings":tag);
 if(e.kind==="background")e.relationships.push(...backgrounds.map(b=>({type:"background",name:b.name,entryId:b.id})));}
 out.push(...entries,...backgrounds);

 for(const [k,lines] of sections.entries()){
 if(k.startsWith("virtuesof")){
  for(const rawLine of lines){
   const m=/^([A-Z][A-Z \-'’]+?)\s+Prerequisite:\s*([A-Z][A-Za-z \-'’]+?)(?:\s+|$)(.+)$/.exec(rawLine);
   if(m){
    const vname=title(m[1]!);
    const prereq=m[2]?.trim();
    const vbody=m[3]!;
    const sectionTitle=`section:virtues of the ${name.toLowerCase()}`;
    out.push({
     kind:"feature",
     id:stableId(o.fingerprint,"feature",vname),
     name:vname,
     summary:[],
     body:[{type:"paragraph",text:vbody}],
     tags:["virtue","cultural",sectionTitle,"keepers-elven-rings"],
     provenance:{book:{fingerprint:o.fingerprint,title:o.bookTitle,edition:o.edition},pages:[{start:start}],sectionPath:[name,"Virtues",vname]},
     warnings:[],
     links:prereq?[{role:"prerequisite",name:prereq}]:[],
     automation:{enabled:false,payload:[]}
    });
   }
  }
 }
 }
 }
 return out;
}
