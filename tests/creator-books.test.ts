import { afterEach, expect, it, vi } from "vitest";
import { catalog,applyChoice } from "../apps/foundry-module/src/creator.js";
afterEach(()=>vi.unstubAllGlobals());
function setup(){
const packs=new Map(); const user={isGM:false};
vi.stubGlobal('game',{system:{id:'dnd5e'},packs,user,settings:{get:()=>false}});
const actor={isOwner:true,type:'character',items:[] as object[],createEmbeddedDocuments:vi.fn(async()=>[{}])};
function add(book:string, flags:object={},name='Synthetic',type='feat'){
const collection='world.'+book,_id='a'.repeat(16);
const data={synthetic:true,_id,name,type,flags:{tomeshare:{schemaVersion:1,entryId:'same',bundleId:book,contentHash:'a'.repeat(64),...flags}},system:{}};
const doc={...data,pack:collection,uuid:`Compendium.${collection}.Item.${_id}`,visible:true,toObject:()=>structuredClone(data)};
const pack={collection,metadata:{packageType:'world'},documentName:'Item',visible:true,testUserPermission:()=>true,getIndex:async()=>[doc],getDocument:async()=>doc};packs.set(collection,pack);return {pack,doc};}
return {actor,user,add};}
it('distinguishes exact copies from revisions while retaining source UUIDs',async()=>{const {actor,add}=setup();add('a');add('b');add('c',{contentHash:'b'.repeat(64)});expect(await catalog(actor)).toMatchObject([{duplicate:true,revision:true},{duplicate:true,revision:true},{duplicate:false,revision:true}]);});

it('rechecks patron approval, visibility and revisions',async()=>{const {actor,add}=setup();const {doc,pack}=add('a',{patron:true});add('b',{gmOnly:true});add('c',{creatorAllowed:false});expect(await catalog(actor)).toMatchObject([{patron:true}]);const [row]=await catalog(actor);doc.flags.tomeshare.contentHash='c'.repeat(64);await expect(applyChoice(actor,row)).rejects.toThrow(/changed/);pack.visible=false;expect(await catalog(actor)).toEqual([]);});
it('blocks a missing required book and level-one Elf-lord even for elves',async()=>{const {actor,add}=setup();add('a',{requiresBooks:['b']});add('c',{},'Elf-lord','class');actor.items.push({type:'race',name:'High Elves'});const rows=await catalog(actor);expect(rows.find(r=>r.book==='a')?.blocked).toMatch(/missing/i);await expect(applyChoice(actor,rows.find(r=>r.book==='c'))).rejects.toThrow(/11/);expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();});
