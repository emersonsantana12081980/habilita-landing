begin;
create table if not exists public.student_journey_changes (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.students(id) on delete cascade,
 changed_by uuid not null references public.profiles(id),
 changed_at timestamptz not null default now(),
 step text not null, status text not null check(status in ('pending','completed')),
 reason text not null, previous_state jsonb not null
);
alter table public.student_journey_changes enable row level security;
revoke all on public.student_journey_changes from public,anon,authenticated;
grant select on public.student_journey_changes to authenticated;
drop policy if exists admin_read_journey_changes on public.student_journey_changes;
create policy admin_read_journey_changes on public.student_journey_changes for select to authenticated
 using(habilita_private.is_admin());

create or replace function public.admin_set_journey_status(p_student uuid,p_step text,p_status text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare s public.students; ordered text[]:=array['initial_application','theory_course','registration','medical','theory_exam','practice','practical_exam','toxicology']; idx integer; k text; cat text;
begin
 if not habilita_private.is_admin() then raise exception 'Somente a administração pode alterar o status'; end if;
 if p_status is null or p_status not in ('pending','completed') then raise exception 'Status inválido'; end if;
 if length(trim(coalesce(p_reason,'')))<3 or length(p_reason)>1000 then raise exception 'Informe um motivo de 3 a 1000 caracteres'; end if;
 idx:=array_position(ordered,p_step);
 if idx is null then raise exception 'Etapa inválida. A LADV exige envio do documento'; end if;
 perform pg_advisory_xact_lock(724426001);
 select * into s from public.students where id=p_student and active and deleted_at is null for update;
 if not found then raise exception 'Cadastro indisponível'; end if;
 if s.licensed_driver then raise exception 'Aluno habilitado não utiliza a jornada de primeira habilitação'; end if;
 if p_status='completed' then
  foreach k in array ordered[1:idx-1] loop
   if not (s.onboarding_steps ? k) then raise exception 'Conclua as etapas anteriores antes de concluir esta etapa'; end if;
  end loop;
  if idx>=6 then
   foreach cat in array case when s.category='A+B' then array['A','B'] else array[s.category] end loop
    if nullif(s.ladv_documents->cat->>'path','') is null or nullif(s.ladv_confirmations->>cat,'') is null then raise exception 'Envie a LADV de cada categoria antes de continuar'; end if;
    perform 1 from storage.objects where bucket_id='student-ladv' and name=s.ladv_documents->cat->>'path';
    if not found then raise exception 'Arquivo LADV não encontrado'; end if;
   end loop;
  end if;
 end if;
 insert into public.student_journey_changes(student_id,changed_by,step,status,reason,previous_state)
 values(s.id,auth.uid(),p_step,p_status,trim(p_reason),jsonb_build_object('steps',s.onboarding_steps,'sources',s.onboarding_sources,'exam_dates',s.practical_exam_dates));
 if p_status='completed' then
  update public.students set onboarding_steps=jsonb_set(onboarding_steps,array[p_step],to_jsonb(now()),true),
   onboarding_sources=jsonb_set(onboarding_sources,array[p_step],'"admin"'::jsonb,true),
   journey_steps=case when p_step in ('registration','theory_course','medical','theory_exam') then jsonb_set(journey_steps,array[p_step],'"completed"'::jsonb,true) else journey_steps end where id=s.id;
  insert into public.student_journey_declarations(student_id,declared_by,step,recorded_by_admin)
   values(s.id,auth.uid(),p_step,true) on conflict(student_id,step) do nothing;
 else
  foreach k in array ordered[idx:array_length(ordered,1)] loop
   update public.students set onboarding_steps=onboarding_steps-k,onboarding_sources=onboarding_sources-k,
    journey_steps=case when k in ('registration','theory_course','medical','theory_exam') then jsonb_set(journey_steps,array[k],'"pending"'::jsonb,true) else journey_steps end where id=s.id;
  end loop;
  if idx<=7 then update public.students set practical_exam_dates='{}'::jsonb where id=s.id; end if;
 end if;
end;
$$;
revoke all on function public.admin_set_journey_status(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.admin_set_journey_status(uuid,text,text,text) to authenticated;
create or replace function public.complete_student_onboarding_step(p_student uuid,p_step text,p_truth boolean)
returns void language plpgsql security definer set search_path='' as $$
declare s public.students; ordered text[]:=array['initial_application','theory_course','registration','medical','theory_exam','practice','practical_exam','toxicology']; step_index integer; i integer; cat text;
begin
 if not (habilita_private.is_admin() or habilita_private.owns_student(p_student)) then raise exception 'Somente o aluno pode declarar suas etapas'; end if;
 if p_truth is distinct from true then raise exception 'Confirme a declaração de veracidade'; end if;
 step_index:=array_position(ordered,p_step);
 if step_index is null then raise exception 'Etapa inválida'; end if;
 perform pg_advisory_xact_lock(724426001);
 select * into s from public.students where id=p_student and active and deleted_at is null for update;
 if not found then raise exception 'Cadastro indisponível'; end if;
 for i in 1..step_index-1 loop
   if not (s.onboarding_steps ? ordered[i]) then raise exception 'Declare a conclusão da etapa anterior'; end if;
 end loop;
 if step_index>=6 then
   foreach cat in array case when s.category='A+B' then array['A','B'] else array[s.category] end loop
     if nullif(s.ladv_documents->cat->>'path','') is null then raise exception 'Envie a LADV de cada categoria antes de continuar'; end if;
   end loop;
 end if;
 if s.onboarding_steps ? p_step then return; end if;
 insert into public.student_journey_declarations(student_id,declared_by,step,recorded_by_admin) values(s.id,auth.uid(),p_step,habilita_private.is_admin()) on conflict(student_id,step) do nothing;
 update public.students set onboarding_steps=jsonb_set(onboarding_steps,array[p_step],to_jsonb(now()),true),
 onboarding_sources=jsonb_set(onboarding_sources,array[p_step],to_jsonb(case when habilita_private.is_admin() then 'admin'::text else 'student'::text end),true),
 journey_steps=case when p_step in ('registration','theory_course','medical','theory_exam')
 then jsonb_set(journey_steps,array[p_step],'"completed"'::jsonb,true) else journey_steps end where id=s.id;
end;
$$;


notify pgrst, 'reload schema';
commit;
