import React from 'react';

export const lessonStatus={scheduled:'Agendada',cancelled:'Cancelada',completed:'Realizada',missed:'Falta'};

export function AgendaStatus({value,onChange}){
  return <label className="block w-full sm:w-48">Status das aulas
    <select className="block w-full rounded-lg border bg-white p-2 text-slate-900" value={value} onChange={e=>onChange(e.target.value)}>
      <option value="scheduled">Ativas</option>
      <option value="cancelled">Canceladas</option>
      <option value="">Todas</option>
    </select>
  </label>;
}
