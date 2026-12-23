import { expect, it } from "vitest";
import { cultures } from "./cultures.js";
import type { Flow } from "../flow.js";
it("keeps prerequisite links distinct from culture membership and carries wrapped rules",()=>{
const entries=cultures(fixture([136,"High Elves"],[138,"Virtues of the High Elves"],[138,"ARTIFICER OF EREGION Prerequisite: Hand-craft A rule."],[138,"Next rule."],[139,"Wood-elves"]),opts);
const v=entries.find(e=>e.name==="Artificer of Eregion");
expect(v).toMatchObject({tags:expect.arrayContaining(["virtue","cultural","section:virtues of the high elves"]),links:expect.arrayContaining([{role:"prerequisite",name:"Hand-craft"}])});
});
const opts={fingerprint:"a".repeat(64),bookTitle:"Test",edition:"One"};
function fixture(...rows:[number,string][]):Flow {
return {flow:rows.map(([page,text])=>({page,half:0,width:600,height:800,bodySize:8.5,blocks:[{kind:text==="High Elves"||text==="Wood-elves"?"heading":"body",size:text.endsWith("elves")||text==="High Elves"?33:9,x:10,y:500,col:0,text}]}))};
}
it("builds linked traits and background fields without granting background skills to the culture",()=>{
const entries=cultures(fixture([136,"High Elves"],[137,"C u l tura l T raits"],[137,"Ability Score Increase. Your Intelligence score increases by 2, and another ability score of your choice increases by 1. Extra Language. You can speak, read, and write Testish, a language. Standard of Living. Modest."],[137,"B ackgrounds"],[137,"TEST PILOT A story. Skill Proficiencies: Fly, Land Tool Proficiencies: A kit Distinctive Features: Keen, Swift"]),opts);
const bg=entries.find(e=>e.name==="Test Pilot");expect(bg).toMatchObject({skillProficiencies:["Fly","Land"],toolProficiencies:["A kit"],tags:expect.arrayContaining(["backgrounds"])});
expect(entries.find(e=>e.name==="High Elves")).toMatchObject({skillProficiencies:[],relationships:expect.arrayContaining([expect.objectContaining({entryId:bg?.id})]),body:expect.arrayContaining([{type:"definition",term:"Languages",text:"You can speak, read, and write Testish, a language."},expect.objectContaining({term:"Ability Score Increase",text:expect.stringContaining(". Then, increase")})])});
});
