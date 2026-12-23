import {expect,it} from 'vitest';
import {ContentEntrySchema} from '@tomeshare/schema';
import type {Flow} from '../flow.js';
import {calling} from './calling.js';
const o={fingerprint:'a'.repeat(64),bookTitle:'Test',edition:'test'};
// Synthetic interleaved columns: distinct tokens stand in for prose.
function fixture():Flow {
const fill=(count:number)=>Array(count).fill('x').join(' ');
const pages=[
[Array.from({length:10},(_,i)=>`${11+i} ${100+i},000 +${4+Math.floor((i+2)/4)}`).join(' '),...Array(13).fill('x'),`${fill(87)} Elven culture ${fill(239)}`],
['x','Elf-lord','x','x',`${fill(11)} 1 +4 Elven- wise, Elf- lord feature ${fill(21)}`,'2 +4 Virtue','x','3 +5 Elf-lord feature x ELF- WARRIOR 4 +5 Craft or Virtue',`${fill(12)} 5 +5 Elf- lord feature ${fill(27)}`,'6 +5 Virtue',`${fill(12)} 7 +6 Elf- lord feature ${fill(8)}`,'8 +6 Elven- mastery ELVEN- CRAFT',`9 +6 Elf- lord feature, Virtue ${fill(29)}`,'10 +6 Lord of the Eldar',`${fill(42)} ELVISH VITALITY ${fill(111)}`,'FOE OF THE DARK LORD',fill(40),`x x LIGHT OF THE TWO TREES HIT DICE: 1d8 ${fill(37)}`,'MIND- PICTURES',`ELVEN- WISE ${fill(16)} Old Lore ${fill(19)} Investigation, Nature, or Per - ${fill(10)} formance. ${fill(101)}`],
['ending','QUICKER THAN SIGHT','x','RADIANCE OF THE STARS','x','SEE THE UNSEEN','x','WRATH REVEALED',`${fill(62)} continuation ${fill(121)}`],
['VIRTUE x Elftheir x','ELVEN- MASTERY x','BODY MASTERY','x','CALLING MASTERY','x',fill(125),'CRAFT MASTERY','x','SENSES MASTERY','x','SKILL MASTERY','x','LORD OF THE ELDAR x']];
return {flow:pages.map((texts,i)=>({page:143+i,half:0,width:600,height:800,bodySize:9,blocks:texts.map(text=>({text,kind:'body',x:0,y:0,col:0,size:9}))}))};
}
it('keeps post-10 advancement distinct from calling levels and choices distinct from grants',()=>{
const entries=calling(fixture(),o).map(e=>ContentEntrySchema.parse(e));const cls=entries[0];if(cls?.kind!=='class')throw Error('missing class');
expect(cls.progression.map(p=>p.level)).toEqual([1,2,3,4,5,6,7,8,9,10]);
expect(cls.links.filter(l=>l.role==='grants-feature').map(l=>l.name)).toEqual(['Elven-wise','Lord of the Eldar']);
const fields=Object.fromEntries(cls.automation.payload.map(p=>[p.key,p.value]));
expect(fields.prerequisites).toMatchObject({elvenCulture:true,minCharacterLevel:11});expect(fields.characterAdvancement).toHaveLength(10);
expect(fields.choices.filter((c:{targets?:string[]})=>c.targets).map((c:{targets?:string[]})=>[c.level,c.targets.length])).toEqual([[1,10],[3,10],[5,10],[7,10],[9,10],[8,5]]);
for(const c of fields.choices)for(const id of c.targets??[])expect(entries.some(e=>e.id===id)).toBe(true);
expect(JSON.stringify(entries.find(e=>e.name==='Mind-pictures')?.body)).toContain('continuation');
expect(JSON.stringify(entries.find(e=>e.name==='Wrath Revealed')?.body)).not.toContain('continuation');
});
it('rejects truncated layouts',()=>expect(()=>calling({flow:[]},o)).toThrow(/Elf-lord/));
