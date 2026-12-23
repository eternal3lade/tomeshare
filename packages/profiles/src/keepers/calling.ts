import {stableId} from '@tomeshare/core';
import type {ContentEntry} from '@tomeshare/schema';
import type {Flow} from '../flow.js';
import type {AssembleOpts} from '../lotr-core/assemble.js';

function check(ok:unknown):asserts ok {if(!ok)throw Error('Unexpected Keepers Elf-lord layout (PDF 143–146)');}
function clean(text:string){return text.replace(/ - /g,'').replace(/- +/g,'-').replace(/ +([.)])/g,'$1').trim()}
// The FL edition's columns share baselines. Reassemble disjoint half-open
// word spans from each merged block, checking its extent before slicing.
function page(flow:Flow,n:number){
 const blocks=flow.flow.find(p=>p.page===n)?.blocks;check(blocks);
 return (index:number,length?:number)=>{
 const text=blocks[index]?.text;check(text);const words=text.split(/\s+/);check(!length||words.length===length);
 return (...ranges:number[])=>{if(!ranges.length)return clean(text);const result:string[]=[];for(let i=0;i<ranges.length;i+=2)result.push(...words.slice(ranges[i],ranges[i+1]));return clean(result.join(' '))};
 };
}
export function calling(flow:Flow,o:AssembleOpts):ContentEntry[]{
 const a=page(flow,143),b=page(flow,144),c=page(flow,145),d=page(flow,146);
 const name=b(1)();check(name==='Elf-lord');
 const rules=a(14,328);
 const culture=rules(78,89,97,107,118,129,140,146);check(culture.includes('Elven culture'));
 const eligibility=rules(28,62,69,78,89,97,107,118,129,140,146,169,178,186).replace('ElfC lord','Elf-lord');
 const advancementText=flow.flow.find(p=>p.page===143)!.blocks.map(b=>b.text).join(' ');
 const characterAdvancement=Array.from(advancementText.matchAll(/\b(1[1-9]|20) ([\d,]+) \+(\d)/g),m=>({level:Number(m[1]),xp:Number(m[2]!.replace(/,/g,'')),proficiencyBonus:Number(m[3])}));
 check(characterAdvancement.length===10);
 const first=b(4,39),third=b(7,12),fifth=b(8,44),seventh=b(10,25),eighth=b(11,6),ninth=b(12,35);
 const progression=[first(11,18),b(5)(),third(0,5),third(7),fifth(12,17),b(9)(),seventh(12,17),eighth(0,4),ninth(0,6),b(13)()].map((line,i)=>{
 const [level,bonus,...features]=line.split(' ');const row=characterAdvancement[i];check(row&&row.level===11+i&&Number(level)===i+1&&bonus===`+${row.proficiencyBonus}`&&features.length);
 return {level:i+1,cells:{'proficiency-bonus':bonus,features:features.join(' ')}};
 });
 const intro=b(14,155),foe=b(16,40),hp=b(17,47),wise=b(19,156),wrath=c(8,184),master=d(6,125);
 const hitPoints=hp(7,14,25,35,44);check(hitPoints.includes('1d8'));
 const wiseText=wise(12,25,34,44,54,65,66,78,91,104,116,127,140,145);
 const skills=wise(39,44,54,55).replace(/\.$/,'').split(/, (?:or )?/);check(skills.length===3&&wiseText.includes('Old Lore'));
 const chooser=[first(0,11,18),b(6)()].join(' ');
 const virtue=d(0)().replace(/^VIRTUE /,'').replace('(see The',`(see ${master(20,23)} The`).replace('Elftheir',`Elf-${master(32,36)} their`)+master(100,101);
 const mastery=d(1)().replace(/^ELVEN-MASTERY /,'');
 const book={fingerprint:o.fingerprint,title:o.bookTitle,edition:o.edition};
 const classRef=stableId(o.fingerprint,'class',name);
 const path=['Callings',name];
 const paragraphs=(...texts:string[])=>texts.map(text=>({type:'paragraph' as const,text}));
 const feature=(label:string,text:string,start:number,level?:number,end=start):ContentEntry=>{
 check(label&&text);
 return {kind:'feature',id:stableId(o.fingerprint,'feature',`${classRef} ${label}`),name:label,featureOf:{classRef,...(level?{level}:{})},body:paragraphs(clean(text)),tags:['feature',name],summary:[],warnings:[],links:[],automation:{enabled:false,payload:[]},provenance:{book,pages:start===end?[{start}]:[{start,end}],sectionPath:[...path,label]}};
 };
 const fixed=[feature('Elven-wise',wiseText,144,1),feature('Lord of the Eldar',d(13)().replace(/^LORD OF THE ELDAR /,''),146,10)];
 const options=[
 feature('Elf-warrior',fifth(0,12,17)+' '+seventh(0,12,17),144),
 feature('Elven-craft',ninth(6)+' '+intro(0,19),144),
 feature('Elvish Vitality',intro(55,68,77,90,100,111,121,133,143,147),144),
 feature('Foe of the Dark Lord',foe(0,9,15,26,36),144),
 feature('Light of the Two Trees',hp(14,25,35,44),144),
 feature('Mind-pictures',[wise(2,12,25,34,44,54,65,66,78,91,104,116,127,140,145),wrath(62,73,81,91,103,113,122,134,145,156,168,172),c(0)()].join(' '),144,undefined,145),
 feature('Quicker than Sight',c(2)(),145),feature('Radiance of the Stars',c(4)(),145),feature('See the Unseen',c(6)(),145),feature('Wrath Revealed',wrath(0,62,73,81,91,103,113,122,134,145,156,168,172),145)
 ];
 const masteries=[feature('Body Mastery',d(3)(),146),feature('Calling Mastery',d(5)()+' '+master(0,20,23,32,36,100,101),146),feature('Craft Mastery',d(8)(),146),feature('Senses Mastery',d(10)(),146),feature('Skill Mastery',d(12)(),146)];
 const headings=[third(5,7),eighth(4),intro(42,44),b(15)(),hp(2,7),b(18)(),...[1,3,5,7].map(i=>c(i)()),...[2,4,7,9,11].map(i=>d(i)()),wise(0,2),d(13)(0,4)];
 const all=[...options,...masteries,...fixed];check(all.every((e,i)=>e.name.toUpperCase()===headings[i]));
 const pick=(level:number,pool:ContentEntry[],group:string)=>({source:'Features',kind:'pick',level,group,min:1,max:1,repeatable:false,options:pool.map(e=>e.name),targets:pool.map(e=>e.id),page:pool[0]!.provenance.pages[0]!.start});
 const choices=[{source:'Skills',kind:'pick',level:1,min:1,max:1,options:skills,page:144},
 ...progression.filter(p=>p.cells.features.includes('Elf-lord feature')).map(p=>pick(p.level,options,'Elf-lord feature')),
 pick(8,masteries,'Elven-mastery'),
 ...progression.filter(p=>p.cells.features.includes('Virtue')).map(({level})=>({source:level===4?'Craft or Virtue':'Virtue',level,kind:'reference',reference:virtue,min:1,max:1,options:level===4?['Craft','Virtue']:[],page:146,additionalCulture:'High Elves',repeatable:false}))];
 const cls:ContentEntry={kind:'class',name,id:classRef,progression,subclassOptions:[],summary:[],warnings:[],tags:['calling','class','keepers-elven-rings'],provenance:{book,pages:[{start:143,end:146}],sectionPath:path},
 body:paragraphs(culture,eligibility,intro(19,42,44,55,68,77,90,100,111,121,133,143,147),hitPoints,chooser,virtue,mastery),
 links:[...fixed.map(e=>({role:'grants-feature',name:e.name,target:e.id,note:String(e.kind==='feature'&&e.featureOf?.level)})),...[...options,...masteries].map(e=>({role:'mentions',name:e.name,target:e.id}))],
 automation:{enabled:true,payload:[{key:'hitDie',value:'d8'},{key:'maxLevel',value:10},{key:'prerequisites',value:{elvenCulture:true,minCharacterLevel:11,maxCharacterLevel:20,multiclass:true,page:143}},{key:'characterAdvancement',value:characterAdvancement},{key:'proficiencies',value:{skills:['Old Lore']}},{key:'choices',value:choices}]}};
 return [cls,...fixed,...options,...masteries];
}
