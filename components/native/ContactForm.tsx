'use client';
import { useState, type FormEvent } from 'react';
import { contactWords as w } from '@/lib/ui-strings';
export default function ContactForm(){
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState('');
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault(); if(busy)return;
  const form=event.currentTarget;
  setBusy(true);setStatus('');
  try{
   const response=await fetch('/api/_site/contact',{method:'POST',body:new URLSearchParams({email:String(new FormData(form).get('email') ?? ''),message:String(new FormData(form).get('message') ?? '')})});
   if(!response.ok) throw new Error();
   form.reset();setStatus(w.sent);
  }catch{setStatus(w.failure);}finally{setBusy(false);}
 }
 return <form action="/api/_site/contact" method="post" className="contact-form" data-shipsite-contact onSubmit={submit}><label>{w.email}<input type="email" name="email" autoComplete="email" maxLength={254} required/></label><label>{w.message}<textarea name="message" rows={6} maxLength={5000} required/></label><button className="primary" disabled={busy} aria-busy={busy}>{busy?w.sending:w.send}</button><p data-shipsite-status role="status" aria-live="polite">{status}</p></form>;
}
