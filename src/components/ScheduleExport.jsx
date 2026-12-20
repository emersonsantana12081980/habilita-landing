import React, {useState} from 'react';
import {supabase} from '../lib/supabase';
import {safeMapsUrl} from './MeetingPoint';

export function ScheduleExport({student,data}) {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [file,setFile]=useState(null);
  const [manual,setManual]=useState(false);
  const digits=(student.phone||'').replace(/\D/g,'');
  const phone=digits.length<=11?'55'+digits:digits;

  async function prepare(){
    setBusy(true);
    setMessage('');
    setManual(false);
    setFile(null);
    try {
      const {data:rows,error}=await supabase.from('lessons').select('*')
        .eq('student_id',student.id).eq('status','scheduled').order('starts_at');
      if(error) throw error;
      const lessons=rows.filter(l=>l.student_id===student.id && l.status==='scheduled')
        .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
      if(!lessons.length) return setMessage('Este aluno não tem aulas agendadas.');
      const {schedulePdf}=await import('../lib/schedulePdf');
      const pdf=schedulePdf(student,lessons,data,safeMapsUrl);
      const slug=student.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/gi,'-');
      const documentFile=new File([pdf.output('blob')], 'Agenda-'+slug+'.pdf',{type:'application/pdf'});
      setFile({pdf,documentFile,count:lessons.length});
    } catch {
      setMessage('Não foi possível gerar a agenda. Tente novamente.');
    } finally {setBusy(false);}
  }

  function download(){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file.documentFile);
    link.download=file.documentFile.name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
  async function share(){
    const files=[file.documentFile];
    try {
      if(navigator.share && navigator.canShare?.({files})){
        await navigator.share({files,title:'Habilita+ | Agenda de aulas'});
        return;
      }
    } catch(error){if(error.name==='AbortError')return;}
    download();
    setManual(true);
  }
  function print(){
    const tab=window.open('','_blank');
    if(!tab)return setMessage('Permita a abertura de uma nova aba ou baixe o PDF para imprimir.');
    tab.opener=null;
    file.pdf.autoPrint();
    const url=file.pdf.output('bloburl');
    tab.location.replace(url);
    setTimeout(()=>URL.revokeObjectURL(url),120000);
    setMessage('Se a impressão não abrir automaticamente, use o ícone de impressora no PDF.');
  }
  const button='rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold';
  return <section aria-label="Agenda em PDF" className="mt-3 rounded-xl bg-slate-50 p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} onClick={prepare} className="rounded-lg bg-green-800 px-3 py-2 font-semibold text-white">
        {busy?'Preparando…':file?'Atualizar PDF':'Gerar agenda em PDF'}
      </button>
      {file && <>
        <button type="button" className={button} onClick={download}>Baixar PDF</button>
        <button type="button" className={button} onClick={print}>Imprimir agenda</button>
        <button type="button" className={button} onClick={share}>Compartilhar PDF</button>
      </>}
    </div>
    <div role="status" className="mt-2">
      {file && <p>{file.count} {file.count===1?'aula agendada':'aulas agendadas'} · {file.documentFile.name}</p>}
      {message}
      {manual && <p>O download foi solicitado. Anexe o PDF à conversa do aluno antes de enviar.{' '}
        {/^55\d{10,11}$/.test(phone) && <a className="font-bold text-green-800 underline" href={'https://wa.me/'+phone} target="_blank" rel="noreferrer">Abrir WhatsApp do aluno</a>}
      </p>}
    </div>
  </section>;
}
