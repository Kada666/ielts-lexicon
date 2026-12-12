import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { collection, doc, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager, runTransaction, serverTimestamp, writeBatch } from 'firebase/firestore';
import type { Repository } from '../db/database';
import type { ReviewEvent } from '../types';
import { importRefId, parseImportRef, type ImportRef } from './imports';
import { compareMnemonicEdits, decodeMnemonicRecord, type MnemonicRecord } from './mnemonics';
import { compareCardRounds, parseCardRound, type CardRound } from '../review/cardRound';
import { supportsReviewHistoryCursor, watchCloudReviewHistory } from './cloudReviewHistory';

let database: ReturnType<typeof initializeFirestore> | undefined;

export function createCloud(config: FirebaseOptions) {
 const app=getApps().find(entry=>entry.name==='lexicon-sync')??initializeApp(config,'lexicon-sync');
 const auth=getAuth(app);
 const db=database??=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})});
 const reviews=(uid:string)=>collection(db,'users',uid,'reviews');
 const imports=(uid:string)=>collection(db,'users',uid,'imports');
 const mnemonics=(uid:string)=>collection(db,'users',uid,'mnemonics');
 const round=(uid:string)=>doc(db,'users',uid,'study','flashcards');
 return {
  watchUser:(callback:(user:User|null)=>void)=>onAuthStateChanged(auth,callback),
  signIn:(email:string,password:string)=>signInWithEmailAndPassword(auth,email,password),
  signOut:()=>signOut(auth),
  watchMnemonics:(uid:string,update:(notes:MnemonicRecord[])=>void,fail:(error:Error)=>void)=>
   onSnapshot(mnemonics(uid),{includeMetadataChanges:true},snapshot=>{
    if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
    update(snapshot.docs.flatMap(row=>{
     const note=decodeMnemonicRecord(row.data(),row.id);
     return note?[note.record]:[];
    }));
   },fail),
  async uploadMnemonics(uid:string,notes:MnemonicRecord[],active:()=>boolean){
   for(let offset=0;offset<notes.length;offset+=5){
    if(!active()||auth.currentUser?.uid!==uid)return;
    const group=notes.slice(offset,offset+5);
    await runTransaction(db,async tx=>{
     if(!active()||auth.currentUser?.uid!==uid)return;
     const rows=group.map(note=>({note,ref:doc(mnemonics(uid),note.word_id)}));
     const stored=await Promise.all(rows.map(({ref})=>tx.get(ref)));
     if(!active()||auth.currentUser?.uid!==uid)return;
     rows.forEach(({ref,note},index)=>{
      const other=decodeMnemonicRecord(stored[index].data(),note.word_id)?.record;
      if(!other||compareMnemonicEdits(note,other)>0)tx.set(ref,note);
     });
    },{maxAttempts:2});
   }
  },
  supportsReviewHistoryCursor:(uid:string)=>supportsReviewHistoryCursor(db,uid),
  watchReviews:(uid:string,update:(events:ReviewEvent[],incremental:boolean,timing:boolean)=>void,fail:(error:unknown)=>void,repo:Repository,epoch:string|undefined)=>
   watchCloudReviewHistory(db,reviews(uid),uid,repo,epoch,update,fail),
  watchCardRound:(uid:string,update:(value:CardRound|null)=>void,fail:(error:Error)=>void)=>
   onSnapshot(round(uid),{includeMetadataChanges:true},snapshot=>{
    if(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites)update(parseCardRound(snapshot.data()));
   },fail),
  async uploadCardRound(uid:string,value:CardRound){
   const ref=round(uid);
   await runTransaction(db,async tx=>{
    if(auth.currentUser?.uid!==uid)throw new Error('同步账号已退出。');
    const other=parseCardRound((await tx.get(ref)).data());
    if(auth.currentUser?.uid!==uid)throw new Error('同步账号已退出。');
    if(!other||compareCardRounds(value,other)>0)tx.set(ref,value);
   },{maxAttempts:1});
  },
  watchImports:(uid:string,update:(refs:ImportRef[])=>void,fail:(error:Error)=>void)=>
   onSnapshot(imports(uid),{includeMetadataChanges:true},snapshot=>{
    if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
    update(snapshot.docs.flatMap(row=>{
     const ref=parseImportRef(row.data());
     return ref&&importRefId(ref)===row.id?[ref]:[];
    }));
   },fail),
  async uploadImports(uid:string,refs:ImportRef[]){
   for(let index=0;index<refs.length;index+=200){
    if(auth.currentUser?.uid!==uid)throw new Error('同步账号已退出。');
    const batch=writeBatch(db);
    for(const ref of refs.slice(index,index+200))batch.set(doc(imports(uid),importRefId(ref)),ref);
    await batch.commit();
   }
  },
  async upload(uid:string,events:ReviewEvent[],incremental:boolean){
   for(let i=0;i<events.length;i+=200){
    if(auth.currentUser?.uid!==uid)throw new Error('同步账号已退出。');
    const batch=writeBatch(db);
    for(const event of events.slice(i,i+200)) {
     batch.set(doc(reviews(uid),event.id),incremental?{...event,received_at:serverTimestamp()}:event,{merge:true});
    }
    await batch.commit();
   }
  }
 };
}
