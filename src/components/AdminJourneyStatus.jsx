import React, {useState} from 'react';
import {supabase} from '../lib/supabase';

export function AdminJourneyStatus({student,step,complete,onSaved}) {
 const [status,setStatus]=useState(complete?'completed':'pending');
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 return <form className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4" onSubmit={async e=>{
  e.preventDefault();if(busy)return;
  if(status==='pending'&&reason.trim().length<3){setMessage('Informe o motivo para voltar esta etapa para pendente (mínimo de 3 caracteres).');return;}
  if(status==='pending'&&!window.confirm('Voltar esta etapa e as etapas seguintes para pendente? Documentos e aulas existentes serão preservados. Novos agendamentos continuarão sujeitos aos requisitos da jornada.'))return;
  setBusy(true);setMessage('');
  try {
   const {error}=await supabase.rpc('admin_set_journey_status',{p_student:student.id,p_step:step.key,p_status:status,p_reason:reason.trim()||'Etapa marcada como concluída pela administração.'});
   if(error)throw error;
   await onSaved();setReason('');setMessage('Status atualizado.');
  } catch(error) {
   setMessage(error.code==='P0001'?error.message:error.code==='PGRST202'?'Execute a atualização editar-status-jornada-adm.sql no Supabase para habilitar esta função.':'Não foi possível atualizar o status. '+(error.message||''));
  } finally {setBusy(false);}
 }}>
  <h4 className="font-bold">Alterar status pela administração</h4>
  <label className="block">Status da etapa<select value={status} onChange={e=>setStatus(e.target.value)} disabled={busy}><option value="pending">Pendente</option><option value="completed">Concluído</option></select></label>
  <label className="block">Motivo da alteração{status==='completed'?' (opcional)':' (obrigatório para voltar a pendente)'}<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000} disabled={busy}/></label>
  <p className="text-xs">Concluir exige as etapas anteriores. Voltar para pendente também redefine as etapas seguintes e limpa datas futuras do exame registradas na jornada. Não altera pagamentos, créditos ou aulas já marcadas.</p>
  <button className="btn btn-green" disabled={busy}>{busy?'Salvando…':'Salvar status da etapa'}</button>
  {message&&<p role="status">{message}</p>}
 </form>;
}
