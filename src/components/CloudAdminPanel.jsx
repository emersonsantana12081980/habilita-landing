import { AdminBookingDialog } from "./AdminBookingDialog";
import { PortalNavIcon } from "./PortalNavIcon";
import { SiteSettings } from "./SiteSettings";
import {MeetingPointManager} from './MeetingPointManager';
import {MeetingPointPicker} from './MeetingPoint';
import { AdminOverview } from "./AdminOverview";
import { StudentRecord } from "./StudentRecord";
import { AdminManualOrder } from './AdminManualOrder';
import { RequestBoard } from "./RequestBoard";
import React, { useEffect, useRef, useState } from "react";
import { InstructorPassword } from './InstructorPassword';
import '../instructor-design.css';
import { Brand } from "./Brand";
import { supabase } from "../lib/supabase";
import { money } from "../store-data";
import { slotRequest } from "../admin-slot";
import { ScheduleSettings } from "./ScheduleSettings";
import { WeeklyCalendar } from "./WeeklyCalendar";
import { ScheduleExport } from "./ScheduleExport";
import { AgendaStatus } from "./AgendaStatus";
import { StudentEditor } from "./StudentEditor";
import { StudentList } from "./StudentList";
import { CatalogManager } from "./CatalogManager";
import { BookingRules } from "./BookingRules";
import { LessonEditor } from "./LessonEditor";
import { LessonDialog } from "./LessonDialog";

const empty = {
  students: [],
  requests: [],
  credits: [],
  instructors: [],
  vehicles: [],
  slots: [],
  lessons: [],
  notifications: [],
};
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
const dayOf = (value) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(value),
  );
const time = (value) =>
  new Date(value).toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
const labels = {
  scheduled: "Agendada",
  completed: "Realizada",
  missed: "Falta",
  cancelled: "Cancelada",
  pending: "Pendente",
  approved: "Aprovado",
  rejected: "Recusado",
};

export function CloudAdminPanel() {
  const [access, setAccess] = useState("loading");
  const [forgot,setForgot]=useState(false);
  const [reset,setReset]=useState(()=>new URLSearchParams(location.search).get('recuperar')==='1');
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [data, setData] = useState(empty);
  const [tab, setTab] = useState("Resumo");
  const [editingStudent, setEditingStudent] = useState(undefined);
  const [historyStudent, setHistoryStudent] = useState(null);
  const [studentFilters, setStudentFilters] = useState({search:"",status:"active",category:""});
  const [requestFilters, setRequestFilters] = useState({search:"",category:"",result:"",from:"",to:""});
  const [day, setDay] = useState(today);
  const [editingLesson, setEditingLesson] = useState(null);
  const [viewingLesson, setViewingLesson] = useState(null);
  const [agendaCategory, setAgendaCategory] = useState("");
  const [agendaStatus,setAgendaStatus]=useState("scheduled");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reasons, setReasons] = useState({});
  const [slot, setSlot] = useState({
    category: "B",
    instructor: "",
    vehicle: "",
    start: "08:00",
    duration: 50,
    interval: 10,
  });
  const [recordTab, setRecordTab] = useState("Resumo");
  const [allowedSlots, setAllowedSlots] = useState({day:"",ids:[]});
  const [bookingOpen, setBookingOpen] = useState(false);
  const [clickedSlot, setClickedSlot] = useState(null);
  const [booking, setBooking] = useState({ student: "", slot: "" });
  const [bookingPoint,setBookingPoint]=useState('');
  const generation = useRef(0);
  const locked = useRef(false);
  const currentUser = useRef(null);
  const loadController = useRef(null);

  async function load() {
    const version = ++generation.current;
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    setLoading(true);
    setData(empty);
    try {
      const { data: role, error } = await supabase
        .rpc("my_access_role")
        .abortSignal(controller.signal);
      if (error) throw error;
      if (version !== generation.current) return;
      if (role !== "admin") {
        setAccess("denied");
        return;
      }
      setAccess("admin");
      const tables = {
        students: "students",
        requests: "package_requests",
        credits: "credit_grants",
        instructors: "instructors",
        vehicles: "vehicles",
        slots: "availability_slots",
        lessons: "lessons",
        notifications: "notifications",
      };
      const results = await Promise.all(
        Object.entries(tables).map(async ([key, table]) => {
          const result = await supabase
            .from(table)
            .select(key === "instructors" ? "id,name,category,active" : "*")
            .abortSignal(controller.signal);
          if (result.error) throw result.error;
          return [key, result.data];
        }),
      );
      if (version === generation.current) setData(Object.fromEntries(results));
    } catch (error) {
      if (version === generation.current) {
        setAccess("error");
        setMessage(
          controller.signal.aborted
            ? "O carregamento demorou demais. Verifique sua conexão e clique em Tentar novamente."
            : error.code === "PGRST202"
              ? "Aplique o SQL de acesso administrativo para ativar o painel."
              : "Não foi possível carregar o painel. Tente novamente.",
        );
      }
    } finally {
      clearTimeout(timeout);
      if (version === generation.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!supabase) {
      setAccess("error");
      setMessage("Supabase não configurado.");
      return;
    }
    let timer;
    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if(event==='PASSWORD_RECOVERY') setReset(true);
        const id = session?.user.id || null;
        if (event !== "INITIAL_SESSION" && id === currentUser.current) return;
        currentUser.current = id;
        loadController.current?.abort();
        generation.current++;
        setData(empty);
        setAccess(session ? "loading" : "login");
        clearTimeout(timer);
        if (session) timer = setTimeout(load, 0);
      },
    );
    return () => {
      generation.current++;
      loadController.current?.abort();
      clearTimeout(timer);
      listener.subscription.unsubscribe();
    };
  }, []);
  // A geração da agenda não bloqueia alunos, pedidos nem configurações.
  useEffect(() => {
    if (
      loading ||
      access !== "admin" ||
      !day ||
      !["Agenda", "Horários avulsos"].includes(tab)
    )
      return;
    const controller = new AbortController();
    let active = true;
    setAllowedSlots({day:"",ids:[]});
    const timeout = setTimeout(() => controller.abort(), 12000);
    (async () => {
      try {
        const allowed = [];
        for (const category of ["A", "B"]) {
          const result = await supabase
            .rpc("available_slots", { p_day: day, p_category: category })
            .abortSignal(controller.signal);
          if (result.error) throw result.error;
          allowed.push(...(result.data || []).map(s=>s.id));
        }
        const result = await supabase
          .from("availability_slots")
          .select("*")
          .gte("starts_at", day + "T00:00:00-03:00")
          .lte("starts_at", day + "T23:59:59.999-03:00")
          .abortSignal(controller.signal);
        if (result.error) throw result.error;
        if (active) {
          setData((previous) => ({ ...previous, slots: result.data }));
          setAllowedSlots({day,ids:allowed});
        }
      } catch {
        if (active)
          setMessage(
            "Não foi possível atualizar os horários automáticos. Você pode continuar usando as configurações e tentar novamente na aba Agenda.",
          );
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [access, day, tab, loading]);
  async function act(operation, success, bookingAction = false) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await operation();
      if (result.error) throw result.error;
      if (bookingAction && !result.data) throw new Error("O banco não retornou a confirmação da aula. Atualize a agenda antes de tentar novamente.");
      await load();
      setMessage(success);
      return true;
    } catch (error) {
      setMessage(
        bookingAction ? (error.code === "PGRST202" ? "A função de agendamento com ponto de encontro não está disponível no banco. Informe este erro à equipe: PGRST202." : (error.message || "Falha na conexão. Confira a agenda antes de tentar novamente.") + (error.code ? ` (Código: ${error.code})` : "")) : error.code === "PGRST202"
          ? "Aplique o SQL confirmar-pagamento-manual.sql no Supabase para ativar a confirmação de pagamento."
          : error.code === "P0001"
          ? error.message
          : "Não foi possível salvar. Atualize o painel e confira os dados.",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const name = (list, id) =>
    list.find((item) => item.id === id)?.name || "Cadastro indisponível";
  const agendaStudent = data.students.find(s=>s.id===booking.student);
  const ownDay = data.lessons
    .filter(
      (l) =>
        dayOf(l.starts_at) === day &&
        (!booking.student || l.student_id===booking.student) &&
        (!agendaStatus || l.status===agendaStatus) &&
        (!agendaCategory || l.category === agendaCategory),
    )
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const daySlots = data.slots
    .filter((s) => dayOf(s.starts_at) === day)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const freeSlots = daySlots.filter(
    (s) =>
      allowedSlots.day === day && allowedSlots.ids.includes(s.id) &&
      (!agendaCategory || s.category === agendaCategory) &&
      s.active && !s.manually_blocked &&
      new Date(s.starts_at) > new Date() &&
      !data.lessons.some(
        (l) =>
          l.status !== "cancelled" &&
          (l.instructor_id === s.instructor_id ||
            l.vehicle_id === s.vehicle_id ||
            l.student_id === booking.student) &&
          new Date(l.starts_at).getTime() <
            new Date(s.ends_at).getTime() + s.interval_minutes * 60000 &&
          new Date(l.blocked_until) > new Date(s.starts_at),
      ),
  );
  const balance = (id, cat) =>
    data.credits
      .filter((c) => c.student_id === id)
      .reduce((n, c) => n + (cat === "A" ? c.lessons_a : c.lessons_b), 0) -
    data.lessons.filter(
      (l) =>
        l.student_id === id && l.category === cat && l.status !== "cancelled",
    ).length;

  return (
    <main className="portal-shell admin-shell min-h-screen bg-slate-50 pb-16">
      <header className="border-b bg-white">
        <div className="container flex flex-wrap items-center justify-between gap-4 py-5">
          <Brand /><span className="portal-area-title">Área administrativa</span>
          {access !== "login" && access !== "loading" && (
            <button
              disabled={busy}
              className="font-semibold"
              onClick={async () => {
                setBusy(true);
                try {
                  const { error } = await supabase.auth.signOut();
                  if (error) throw error;
                  setMessage("");
                } catch {
                  setMessage("Não foi possível sair. Tente novamente.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Sair da administração
            </button>
          )}
        </div>
      </header>
      <div className="container py-8">
        <h1 className="text-3xl font-extrabold">Gerenciador Habilita+</h1>
        {message && (
          <p role="status" className="mt-5 rounded-xl bg-blue-50 p-4">
            {message}
          </p>
        )}
        {reset && currentUser.current ? <InstructorPassword onDone={()=>{
          setReset(false); setForgot(false);
          history.replaceState(null,'','/admin');
          setMessage('Senha atualizada com sucesso.');
        }}/> : access === "loading" ? (
          <p role="status" className="mt-6">
            Verificando acesso…
          </p>
        ) : access === "login" ? (
          <section className="admin-card mt-6 max-w-md">
            <h2 className="text-xl font-bold">{forgot?'Recuperar senha do administrador':'Acesso administrativo'}</h2>
            <p className="my-3">
              {forgot?'Informe seu e-mail administrativo para receber o link de recuperação.':'Entre com sua conta autorizada para gerenciar a Habilita+.'}
            </p>
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (locked.current) return;
                locked.current = true;
                setBusy(true);
                setMessage("");
                try {
                  if(forgot){
                    const {error}=await supabase.auth.resetPasswordForEmail(email.trim(),{
                      redirectTo:location.origin+'/admin?recuperar=1'
                    });
                    if(error)throw error;
                    setMessage('Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha. Confira também a pasta de spam.');
                    return;
                  }
                  setReset(false);
                  const { error } = await supabase.auth.signInWithPassword({
                    email: email.trim(),
                    password,
                  });
                  if (error) throw error;
                  setPassword("");
                } catch {
                  setMessage(
                    forgot?'Não foi possível solicitar o link. Aguarde um minuto e tente novamente.':"Não foi possível entrar. Confira seu e-mail e sua senha.",
                  );
                } finally {
                  locked.current = false;
                  setBusy(false);
                }
              }}
            >
              <label className="block">
                E-mail administrativo
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              {!forgot && <label className="block">
                Senha
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>}
              <button disabled={busy} className="btn btn-green w-full">
                {forgot?(busy?'Enviando…':'Enviar link de recuperação'):(busy ? "Entrando…" : "Entrar no painel")}
              </button>
            </form>
            <button type="button" disabled={busy} className="mt-3 min-h-11 font-semibold text-green-800 underline"
              onClick={()=>{setForgot(!forgot);setMessage('');setPassword('');}}>
              {forgot?'Voltar ao login':'Esqueci minha senha'}
            </button>
          </section>
        ) : access === "denied" ? (
          <section className="admin-card mt-6">
            <h2 className="text-xl font-bold">Acesso restrito</h2>
            <p className="mt-3">Sua conta não tem permissão administrativa.</p>
            <button className="btn btn-green mt-4" onClick={load}>
              Verificar acesso novamente
            </button>
          </section>
        ) : access === "error" ? (
          <button className="btn btn-green mt-5" onClick={load}>
            Tentar novamente
          </button>
        ) : (
          <>
            <div className="portal-nav my-5 flex flex-wrap gap-2">
              {[
                "Resumo",
                "Agenda",
                "Alunos",
                "Pedidos",
                "Configurar agenda",
                "Pontos de encontro",
                "Horários avulsos",
                "Catálogo",
                "Instrutores",
                "Configurações do site",
                "Regras",
              ].map((t) => (
                <button
                  key={t}
                  className={`rounded-xl px-4 py-3 font-bold ${t === tab ? "bg-slate-900 text-white" : "border bg-white"}`}
                  aria-current={t === tab ? "page" : undefined}
                  onClick={() => setTab(t)}
                >
                  <PortalNavIcon name={t}/><span>{t}</span>
                  {t === "Pedidos" &&
                    ` (${data.requests.filter((r) => r.status === "pending").length})`}
                </button>
              ))}
              <button
                disabled={busy || loading}
                className="rounded-xl border px-4 py-3"
                onClick={load}
              >
                Atualizar
              </button>
            </div>
            {loading ? (
              <p role="status">Carregando dados…</p>
            ) : (
              <fieldset disabled={busy} className="min-w-0">
                {tab === "Resumo" && <AdminOverview data={data} onLesson={setViewingLesson} onNavigate={(target,today)=>{
                  setTab(target);setDay(today);setAgendaCategory("");setBooking({student:"",slot:""});
                  if(target === "Alunos")setStudentFilters({search:"",status:"active",category:""});
                  if(target === "Pedidos")setRequestFilters({search:"",category:"",result:"pending",from:"",to:""});
                }} />}

                {!!data.notifications.filter((n) => !n.read_at).length && (
                  <section className="admin-card mb-5">
                    <h2 className="font-bold">Novos agendamentos</h2>
                    {data.notifications
                      .filter((n) => !n.read_at)
                      .map((n) => {
                        const lesson = data.lessons.find(
                          (l) => l.id === n.lesson_id,
                        );
                        return (
                          <div
                            className="mt-3 flex flex-wrap items-center justify-between gap-3"
                            key={n.id}
                          >
                            <p>
                              {lesson
                                ? `${name(data.students, lesson.student_id)} · ${dayOf(lesson.starts_at)} às ${time(lesson.starts_at)}`
                                : "Nova aula"}
                            </p>
                            <button
                              className="text-green-700 underline"
                              onClick={() => {
                                if (lesson) {
                                  setDay(dayOf(lesson.starts_at));
                                  setTab("Agenda");
                                }
                                act(
                                  () =>
                                    supabase
                                      .from("notifications")
                                      .update({
                                        read_at: new Date().toISOString(),
                                      })
                                      .eq("id", n.id),
                                  "Aviso marcado como lido.",
                                );
                              }}
                            >
                              Ver e marcar como lido
                            </button>
                          </div>
                        );
                      })}
                  </section>
                )}
                {(tab === "Agenda" || tab === "Horários avulsos") && (
                  <label className="mb-5 block max-w-xs">
                    Data (horário de Brasília)
                    <input
                      type="date"
                      required
                      value={day}
                      onChange={(e) => {
                        setDay(e.target.value);
                        setBooking((b) => ({ ...b, slot: "" }));
                      }}
                    />
                  </label>
                )}
                {tab === "Alunos" && (
                  <>
                    <button
                      className="btn btn-green mb-4"
                      onClick={() => setEditingStudent(null)}
                    >
                      Cadastrar aluno
                    </button>
                    {editingStudent !== undefined && (
                      <StudentEditor
                        key={editingStudent?.id || "new"}
                        student={editingStudent}
                        onSaved={() => {
                          setEditingStudent(undefined);
                          load();
                        }}
                      />
                    )}
                    {historyStudent && <StudentRecord initialTab={recordTab} student={historyStudent} data={data} onStudentUpdated={updated=>{
                      setData(current=>({...current,students:current.students.map(student=>student.id===updated.id?updated:student)}));
                      setHistoryStudent(current=>current?.id===updated.id?updated:current);
                    }} onAdded={async message=>{setHistoryStudent(null);await load();setMessage(message);}} onClose={()=>setHistoryStudent(null)} onEdit={student=>{setHistoryStudent(null);setEditingStudent(student);}} onStatus={(student,active)=>{
                      setHistoryStudent(null);setEditingStudent(undefined);
                      act(()=>supabase.from("students").update({active}).eq("id",student.id).select("id").single(), active ? "Cadastro restaurado." : "Cadastro enviado ao arquivo morto.");
                    }} />}
                    <StudentList
                      onDeleted={() => { setEditingStudent(undefined); setHistoryStudent(null); setMessage("Cadastro excluído."); return load(); }}
                      filters={studentFilters}
                      setFilters={setStudentFilters}
                      students={data.students}
                      balance={balance}
                      onEdit={setEditingStudent}
                      onHistory={student => { setRecordTab("Resumo"); setHistoryStudent(student); }}
                      onCredits={student => { setRecordTab("Adicionar aulas"); setHistoryStudent(student); }}
                      onBook={(student) => {
                        setTab("Agenda"); setDay(today); setAgendaCategory(""); setAgendaStatus("scheduled");
                        setBooking({student:student.id,slot:""}); setBookingPoint(""); setBookingOpen(true);
                        setMessage(""); window.scrollTo({top:0,behavior:"smooth"});
                      }}
                      onStatus={(student, active) => {
                        setEditingStudent(undefined);
                        setHistoryStudent(null);
                        act(async () => {
                          const result = await supabase.from("students")
                            .update({ active }).eq("id", student.id).select("id").single();
                          return result;
                        }, active ? "Cadastro restaurado." : "Cadastro enviado ao arquivo morto. Histórico e créditos preservados.");
                      }}
                    />
                  </>
                )}
                {tab === "Catálogo" && <CatalogManager />}
                {tab === "Instrutores" && <CatalogManager initialKind="instructors" instructorsOnly />}
                {tab === "Configurações do site" && <SiteSettings />}
                {tab === "Pontos de encontro" && <MeetingPointManager instructors={data.instructors}/>}
                {tab === "Regras" && <BookingRules />}
                {tab === "Agenda" && (
                  <div className="mb-5 flex flex-wrap items-end gap-4 rounded-2xl border bg-white p-4">
                    <label className="block w-full sm:w-64">
                      Filtrar agenda por categoria
                      <select
                        value={agendaCategory}
                        onChange={(e) => {
                          setAgendaCategory(e.target.value);
                          setBooking((b) => ({ ...b, slot: "" }));
                        }}
                      >
                        <option value="">Todas as categorias</option>
                        <option value="A">Moto — Categoria A</option>
                        <option value="B">Carro — Categoria B</option>
                      </select>
                    </label>
                    <label className="block w-full sm:w-72">
                      Filtrar agenda por aluno
                      <select value={booking.student} onChange={e=>{
                        setBooking({student:e.target.value,slot:""});
                        setBookingPoint("");
                        setClickedSlot(null);
                      }}>
                        <option value="">Todos os alunos</option>
                        {data.students.filter(s=>s.active).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(s=>
                          <option key={s.id} value={s.id}>{s.name} · {s.phone?.slice(-4)}</option>
                        )}
                      </select>
                    </label>
                    <AgendaStatus value={agendaStatus} onChange={setAgendaStatus}/>
                    <p className="pb-2 text-sm text-slate-600">
                      {ownDay.length} agendamento
                      {ownDay.length === 1 ? "" : "s"} no dia selecionado
                    </p>
                    {agendaStudent && <div className="w-full">
                      <ScheduleExport key={agendaStudent.id+agendaStatus} student={agendaStudent} data={data} status={agendaStatus}/>
                    </div>}
                  </div>
                )}
                {tab === "Agenda" && day && (
                  <WeeklyCalendar
                    status={agendaStatus}
                    studentId={booking.student}
                    onView={setViewingLesson}
                    day={day}
                    onDay={setDay}
                    onBook={(date, selected = null) => {setDay(date);setClickedSlot(selected);setBooking(b=>({...b,slot:selected?.id || ""}));setBookingPoint("");setMessage("");setBookingOpen(true);}}
                    category={agendaCategory}
                    students={data.students}
                    instructors={data.instructors}
                    lessons={data.lessons}
                  />
                )}
                {tab === "Pedidos" && (
                  <>
                  <AdminManualOrder students={data.students} onSaved={async message=>{await load();setMessage(message);}}/>
                  <RequestBoard requests={data.requests} students={data.students} reasons={reasons} setReasons={setReasons} act={act} filters={requestFilters} setFilters={setRequestFilters} />
                  </>
                )}
                {tab === "Configurar agenda" && (
                  <ScheduleSettings
                    instructors={data.instructors}
                    vehicles={data.vehicles}
                  />
                )}
                {tab === "Horários avulsos" && (
                  <>
                    <form
                      className="admin-card grid gap-4 sm:grid-cols-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const result = slotRequest(day, slot);
                        if (result.error) {
                          setMessage(result.error);
                          return;
                        }
                        act(
                          () => supabase.rpc("publish_slot", result.params),
                          "Horário liberado para os alunos.",
                        );
                      }}
                    >
                      <h2 className="text-xl font-bold sm:col-span-2">
                        Liberar horário
                      </h2>
                      <p className="text-sm text-slate-600 sm:col-span-2">
                        Data selecionada:{" "}
                        <strong>
                          {day
                            ? day.split("-").reverse().join("/")
                            : "Escolha uma data acima"}
                        </strong>
                        . Esta ação libera uma vaga; o agendamento do aluno vem
                        depois.
                      </p>
                      <label>
                        Categoria
                        <select
                          value={slot.category}
                          onChange={(e) =>
                            setSlot((s) => ({
                              ...s,
                              category: e.target.value,
                              instructor: "",
                              vehicle: "",
                            }))
                          }
                        >
                          <option value="A">Moto</option>
                          <option value="B">Carro</option>
                        </select>
                      </label>
                      <label>
                        Instrutor
                        <select
                          required
                          value={slot.instructor}
                          onChange={(e) =>
                            setSlot((s) => ({
                              ...s,
                              instructor: e.target.value,
                            }))
                          }
                        >
                          <option value="">Selecione</option>
                          {data.instructors
                            .filter(
                              (i) =>
                                i.active && i.category.includes(slot.category),
                            )
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Veículo
                        <select
                          required
                          value={slot.vehicle}
                          onChange={(e) =>
                            setSlot((s) => ({ ...s, vehicle: e.target.value }))
                          }
                        >
                          <option value="">Selecione</option>
                          {data.vehicles
                            .filter(
                              (v) => v.active && v.category === slot.category,
                            )
                            .map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Início
                        <input
                          required
                          type="time"
                          value={slot.start}
                          onChange={(e) =>
                            setSlot((s) => ({ ...s, start: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Duração (minutos)
                        <input
                          type="number"
                          min="15"
                          max="180"
                          required
                          value={slot.duration}
                          onChange={(e) =>
                            setSlot((s) => ({ ...s, duration: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Intervalo (minutos)
                        <input
                          type="number"
                          min="0"
                          max="120"
                          required
                          value={slot.interval}
                          onChange={(e) =>
                            setSlot((s) => ({ ...s, interval: e.target.value }))
                          }
                        />
                      </label>
                      <button className="btn btn-green" disabled={!day}>
                        Liberar horário
                      </button>
                    </form>
                    <div className="mt-5 space-y-3">
                      {daySlots.map((s) => (
                        <article
                          className="admin-card flex flex-wrap items-center justify-between gap-3"
                          key={s.id}
                        >
                          <p>
                            {time(s.starts_at)} ·{" "}
                            {name(data.instructors, s.instructor_id)} ·{" "}
                            {name(data.vehicles, s.vehicle_id)} ·{" "}
                            {s.active ? "Liberado" : "Bloqueado"}
                          </p>
                          {s.active && (
                            <button
                              className="text-red-700 underline"
                              onClick={() =>
                                act(
                                  () =>
                                    supabase
                                      .from("availability_slots")
                                      .update(
                                        s.rule_id
                                          ? {
                                              active: false,
                                              manually_blocked: true,
                                            }
                                          : { active: false },
                                      )
                                      .eq("id", s.id),
                                  "Horário bloqueado. Aulas já reservadas foram mantidas.",
                                )
                              }
                            >
                              Bloquear novas reservas
                            </button>
                          )}
                        </article>
                      ))}
                    </div>
                  </>
                )}
                {tab === "Agenda" && (
                  <>
                    <button className="btn btn-green mb-5" onClick={()=>{setBookingOpen(true);setBookingPoint("");}}>Agendar para um aluno</button>
                    {bookingOpen && <AdminBookingDialog day={day} busy={busy} onClose={()=>setBookingOpen(false)}>
                    <form
                      className="admin-card mt-6 space-y-4"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const saved = await act(
                          () =>
                            supabase.rpc("book_lesson", {
                              p_student: booking.student,
                              p_slot: booking.slot,
                              p_point: bookingPoint,
                            }),
                          "Aula agendada com o crédito do aluno.",
                          true,
                        );
                        if(saved){setAgendaStatus("scheduled");setBookingOpen(false);setBooking(b=>({...b,slot:""}));setBookingPoint("");}
                      }}
                    >
                      <h2 className="text-xl font-bold">
                        Agendar para um aluno
                      </h2>
                      <p className="text-sm text-slate-600">Escolha a data acima, o aluno, o horário e o ponto de encontro. A aula aparecerá na agenda do aluno e do instrutor.</p>
                      <label>
                        Aluno
                        <select
                          aria-label="Aluno"
                          required
                          value={booking.student}
                          onChange={(e) =>
                            {
                              const student = e.target.value;
                              const selected = data.slots.find(s => s.id === booking.slot) || (clickedSlot?.id === booking.slot ? clickedSlot : null);
                              const conflict = selected && data.lessons.some(l => l.student_id === student && l.status !== "cancelled" && new Date(l.starts_at).getTime() < new Date(selected.ends_at).getTime() + selected.interval_minutes * 60000 && new Date(l.blocked_until) > new Date(selected.starts_at));
                              const slot = !conflict ? booking.slot : "";
                              setBooking({student, slot});
                              if (!slot) setBookingPoint("");
                            }
                          }
                        >
                          <option value="">Selecione</option>
                          {data.students
                            .filter((s) => s.active)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Horário livre
                        <select
                          aria-label="Horário livre"
                          required
                          value={booking.slot}
                          onChange={(e) =>
                            { setBooking((b) => ({ ...b, slot: e.target.value })); setBookingPoint(""); }
                          }
                        >
                          <option value="">Selecione</option>
                          {booking.slot && !freeSlots.some(s=>s.id===booking.slot) && <option value={booking.slot} disabled>{clickedSlot?.id===booking.slot ? `${time(clickedSlot.starts_at)} · ${clickedSlot.category} · ${name(data.instructors,clickedSlot.instructor_id)}` : "Horário selecionado"} — {allowedSlots.day!==day ? "verificando disponibilidade…" : "não está mais disponível"}</option>}
                          {freeSlots.map((s) => (
                            <option key={s.id} value={s.id}>
                              {time(s.starts_at)} · {s.category} ·{" "}
                              {name(data.instructors, s.instructor_id)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="text-sm text-slate-500">
                        A confirmação depende de crédito disponível da
                        categoria.
                      </p>
                      {booking.student && <p className="rounded-lg bg-green-50 p-3 text-sm">Saldo disponível: {balance(booking.student, "A")} aulas de moto · {balance(booking.student, "B")} aulas de carro.</p>}
                      {allowedSlots.day!==day ? <p className="text-sm" role="status">Verificando os horários deste dia. Sua seleção será mantida.</p> : !freeSlots.length && <p className="text-sm text-amber-800">Nenhum horário livre nesta data. Escolha outro dia ou cadastre horários no painel.</p>}
                      <MeetingPointPicker slot={booking.slot} adminSlot={freeSlots.find(s=>s.id===booking.slot)} value={bookingPoint} onChange={setBookingPoint}/>
                      <button className="btn btn-green" disabled={busy || !booking.student || !booking.slot || !bookingPoint || allowedSlots.day!==day || !freeSlots.some(s=>s.id===booking.slot)}>
                        Confirmar agendamento
                      </button>
                    </form>
                    {message && <p role="status" className="mt-4">{message}</p>}
                    </AdminBookingDialog>}
                    <section className="space-y-4">
                      {ownDay.map((l) => (
                        <article className="admin-card" key={l.id}>
                          <h2 className="text-xl font-bold">
                            {time(l.starts_at)} ·{" "}
                            {name(data.students, l.student_id)}
                          </h2>
                          <p>
                            {name(data.instructors, l.instructor_id)} ·
                            Categoria {l.category} · {labels[l.status]}
                          </p>
                          {l.status === "scheduled" && (
                            <div className="mt-4 flex flex-wrap gap-3">
                              <button
                                className="rounded-xl bg-green-100 px-4 py-2 font-semibold text-green-900"
                                onClick={() => setEditingLesson(l.id)}
                              >
                                Editar agendamento
                              </button>
                              {["completed", "missed", "cancelled"].map(
                                (state) => (
                                  <button
                                    key={state}
                                    disabled={
                                      state !== "cancelled" &&
                                      new Date(l.ends_at) > new Date()
                                    }
                                    className="rounded-xl border px-4 py-2"
                                    onClick={() => {
                                      if (
                                        state === "cancelled" &&
                                        !window.confirm(
                                          "Cancelar esta aula e devolver o crédito ao aluno?",
                                        )
                                      )
                                        return;
                                      act(
                                        () =>
                                          supabase.rpc("set_lesson_status", {
                                            p_lesson: l.id,
                                            p_status: state,
                                          }),
                                        "Status da aula atualizado.",
                                      );
                                    }}
                                  >
                                    {state === "cancelled"
                                      ? "Cancelar aula"
                                      : labels[state]}
                                  </button>
                                ),
                              )}
                            </div>
                          )}
                          {l.status === "scheduled" &&
                            editingLesson === l.id && (
                              <LessonEditor
                                key={l.id}
                                lesson={l}
                                instructors={data.instructors}
                                vehicles={data.vehicles}
                                onClose={() => setEditingLesson(null)}
                                onSaved={(nextDay) => {
                                  setEditingLesson(null);
                                  setDay(nextDay);
                                  load();
                                  setMessage(
                                    "Agendamento alterado. O mesmo crédito foi mantido.",
                                  );
                                }}
                              />
                            )}
                        </article>
                      ))}
                      {!ownDay.length && (
                        <p>
                          {agendaCategory
                            ? "Nenhuma aula desta categoria no dia selecionado."
                            : "Nenhuma aula agendada neste dia."}
                        </p>
                      )}
                    </section>

                  </>
                )}
              </fieldset>
            )}
          </>
        )}
      </div>
      {viewingLesson && (
        <LessonDialog
          key={viewingLesson.id}
          lesson={viewingLesson}
          students={data.students}
          instructors={data.instructors}
          vehicles={data.vehicles}
          onClose={() => setViewingLesson(null)}
          onSaved={(nextDay) => {
            setViewingLesson(null);
            if (nextDay) setDay(nextDay);
            load();
          }}
        />
      )}
    </main>
  );
}
