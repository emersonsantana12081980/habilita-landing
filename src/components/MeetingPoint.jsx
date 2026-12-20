import React, {useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';

export function safeMapsUrl(value){
 try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&((['maps.app.goo.gl','maps.google.com'].includes(u.hostname))||(['www.google.com','google.com','goo.gl'].includes(u.hostname)&&u.pathname.startsWith('/maps')))?u.href:null;}catch{return null;}
}
export function MeetingPoint({point}){
 if(!point)return <p className="mt-2 text-sm text-slate-500">Ponto de encontro: combine com a equipe.</p>;
 const url=safeMapsUrl(point.maps_url);
 return <div className="mt-3 rounded-xl border border-slate-200 p-3 text-sm"><p className="font-semibold">Ponto de encontro: {point.name}</p><p>{point.address}</p>{point.instructions&&<p className="mt-1">{point.instructions}</p>}{url&&<a className="inline-block py-2 font-semibold text-green-800 underline" href={url} target="_blank" rel="noopener noreferrer">Ver no Google Maps ↗</a>}</div>;
}
const zone='America/Sao_Paulo';
function pointReasons(point,slot){
 const start=new Date(slot.starts_at),end=new Date(slot.ends_at);
 const clock=d=>d.toLocaleTimeString('pt-BR',{timeZone:zone,hourCycle:'h23'});
 const day=d=>d.toLocaleDateString('sv-SE',{timeZone:zone});
 const weekday=new Date(day(start)+'T12:00:00Z').getUTCDay();
 const reasons=[];
 if(!point.active)reasons.push('desativado');
 if(point.instructor_id!==slot.instructor_id)reasons.push('outro instrutor');
 if(![slot.category,'A+B'].includes(point.category))reasons.push('somente categoria '+point.category);
 if(!point.weekdays.includes(weekday))reasons.push('sem atendimento neste dia da semana');
 if(day(start)!==day(end)||clock(start)<point.opens||clock(end)>point.closes)
   reasons.push('atende das '+point.opens.slice(0,5)+' às '+point.closes.slice(0,5));
 return reasons.join(' · ') || 'não retornado pelo banco. Confira a configuração no Supabase';
}

function AdminPointDetails({slot,points}){
 const [rows,setRows]=useState(null);
 useEffect(()=>{
   let active=true;
   supabase.from('meeting_points').select('*').order('name').then(({data,error})=>{
     if(active)setRows(error?false:data);
   }).catch(()=>{if(active)setRows(false);});
   return()=>{active=false;};
 },[]);
 if(rows===false)return <p>Não foi possível conferir os demais pontos.</p>;
 if(!rows)return null;
 const excluded=rows.filter(p=>!points.some(option=>option.id===p.id));
 if(!excluded.length)return null;
 return <details className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
   <summary className="cursor-pointer font-semibold">Por que outros pontos não aparecem? ({excluded.length})</summary>
   <ul className="my-2 divide-y divide-amber-200">{excluded.map(p=><li className="py-2" key={p.id}><strong>{p.name}</strong> — {pointReasons(p,slot)}</li>)}</ul>
   <p>Para ajustar, abra Pontos de encontro e clique em Editar / desativar. O período precisa cobrir a aula inteira.</p>
 </details>;
}

export function MeetingPointPicker({slot,value,onChange,adminSlot}){
 const [points,setPoints]=useState([]),[state,setState]=useState(''),[loaded,setLoaded]=useState('');
 useEffect(()=>{
  let alive=true; setPoints([]);setLoaded('');setState(slot?'Carregando pontos…':'');onChange('');
  if(slot)supabase.rpc('meeting_point_options',{p_slot:slot}).then(({data,error})=>{
   if(!alive)return;setLoaded(slot);setPoints(error?[]:data||[]);setState(error?'Não foi possível carregar os pontos. Confira se a atualização do banco foi aplicada.':data?.length?'':'Nenhum ponto disponível neste horário. Escolha outro horário ou fale com a equipe.');
   if(!error&&data?.length===1)onChange(data[0].id);
  }).catch(()=>{if(alive)setState('Não foi possível carregar os pontos. Tente outro horário.');});
  return()=>{alive=false;};
 },[slot]);
 if(!slot)return null;
 return <div className="my-4">{state&&<p role="status">{state}</p>}{loaded===slot&&points.length>0&&<><label>Ponto de encontro<select aria-label="Ponto de encontro" required value={value} onChange={e=>onChange(e.target.value)}><option value="">Selecione o local</option>{points.map(p=><option key={p.id} value={p.id}>{p.name} — {p.address}</option>)}</select></label><MeetingPoint point={points.find(p=>p.id===value)}/></>}
 {adminSlot && loaded===slot && <AdminPointDetails key={slot} slot={adminSlot} points={points}/>}</div>;
}
