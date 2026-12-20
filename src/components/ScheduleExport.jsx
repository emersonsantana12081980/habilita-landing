import React, {useState} from 'react';
import {supabase} from '../lib/supabase';
import {safeMapsUrl} from './MeetingPoint';

import {lessonStatus} from './AgendaStatus';

export function ScheduleExport({student,data,status='scheduled'}) {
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
      let query=supabase.from('lessons').select('*').eq('student_id',student.id);
      if(status) query=query.eq('status',status);
      const {data:rows,error}=await query.order('starts_at');
      if(error) throw error;
      const lessons=rows.filter(l=>l.student_id===student.id && (!status || l.status===status))
        .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
      if(!lessons.length) return setMessage('Nenhuma aula encontrada para este filtro.');
      const {schedulePdf}=await import('../lib/schedulePdf');
      const pdf=schedulePdf(student,lessons,data,safeMapsUrl,lessonStatus);
      const slug=student.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/gi,'-');
      const documentFile=new File([pdf.output('blob')], 'Agenda-'+slug+'.pdf',{type:'application/pdf'});
      setFile({pdf,documentFile,count:lessons.length,lessons});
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
  return <section aria-label="Agenda em PDF" className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 p-4 text-white">
      <div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">Agenda individual</p>
        <h3 className="break-words text-lg font-bold text-white">{student.name}</h3>
        <p className="text-xs text-slate-200">PDF · {status==='scheduled'?'Aulas ativas':status?'Aulas canceladas':'Todas as aulas'} · Todas as datas e categorias</p>
      </div>
      <button type="button" disabled={busy} onClick={prepare} className="rounded-lg bg-green-800 px-3 py-2 font-semibold text-white">
        {busy?'Preparando…':file?'Atualizar PDF':'Gerar agenda em PDF'}
      </button>
    </div>
    {file && <>
      <ol className="max-h-60 divide-y overflow-y-auto">
        {file.lessons.map(l=>{
          const zone={timeZone:'America/Sao_Paulo'};
          const start=new Date(l.starts_at);
          const clock=value=>new Date(value).toLocaleTimeString('pt-BR',{...zone,timeStyle:'short'});
          return <li key={l.id} className="flex items-center gap-3 px-4 py-3">
            <div className="rounded-xl bg-emerald-50 p-2 text-center font-bold text-green-900">
              {start.toLocaleDateString('pt-BR',zone)}
              <div className="text-xs font-normal">{start.toLocaleDateString('pt-BR',{...zone,weekday:'long'})}</div>
            </div>
            <div className="min-w-0 break-words">
              <strong>{clock(start)}{l.ends_at && ' às '+clock(l.ends_at)} · {l.category==='A'?'Moto':'Carro'}</strong>
              <p className={l.status==='cancelled'?'font-bold text-red-700':'text-slate-600'}>{lessonStatus[l.status]} · {l.meeting_point?.name || 'Ponto de encontro a combinar'}</p>
            </div>
          </li>;
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-3">
        <button type="button" className={button} onClick={download}>Baixar PDF</button>
        <button type="button" className={button} onClick={print}>Imprimir agenda</button>
        <button type="button" className={button} onClick={share}>Compartilhar PDF</button>
      </div>
    </>}
    <div role="status" className="break-words px-4 py-2 empty:hidden">
      {file && <p>{file.count} {file.count===1?'aula':'aulas'}{status==='scheduled'?(file.count===1?' agendada':' agendadas'):''} · {file.documentFile.name}</p>}
      {message}
      {manual && <p>O download foi solicitado. Anexe o PDF à conversa do aluno antes de enviar.{' '}
        {/^55\d{10,11}$/.test(phone) && <a className="font-bold text-green-800 underline" href={'https://wa.me/'+phone} target="_blank" rel="noreferrer">Abrir WhatsApp do aluno</a>}
      </p>}
    </div>
  </section>;
}
