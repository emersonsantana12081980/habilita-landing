import { StudentLicenseChoice } from './StudentLicenseChoice';
import {MeetingPointPicker} from './MeetingPoint';
import {TermsGate,TERMS_VERSION} from './TermsGate';
import {LicensedDashboard,licensedPages} from './LicensedDashboard';
import {LicensedIntro} from './LicensedIntro';
import {LicensedServices} from './LicensedServices';
import '../licensed-landing.css';
import { canBookJourney, journeyPortalLocked } from '../lib/student-journey';
import { studentPages, StudentIdentity, StudentSupport, StudentDashboard, StudentJourney, StudentProgress, StudentPackageSummary, StudentUpdates, StudentPayments, StudentMonth } from "./StudentDesign";
import { Bell, UserRound } from "lucide-react";
import { PlanChoice } from "./PlanChoice";
import { readPlanChoice } from "../data/experience-plans";
import { PortalNavIcon } from "./PortalNavIcon";
import { StudentStart } from "./StudentStart";
import { ManualPayment } from "./ManualPayment";
import { StudentEnrollmentEntry } from "./EnrollmentEntry";
import { StudentRequests } from "./RequestBoard";
import { StudentPackageCatalog } from "./StudentPackageCatalog";
import { StudentLessons } from "./StudentLessons";
import { trackLanding } from "../lib/landing-events";
import React, { useEffect, useRef, useState } from "react";
import { Brand } from "./Brand";
import { CloudProfileEditor } from "./CloudProfileEditor";
import { BookingRules } from "./BookingRules";
import { supabase } from "../lib/supabase";
import { money, whatsappUrl } from "../store-data";

const empty = {
  student: null,
  packages: [],
  credits: [],
  lessons: [],
  requests: [],
  settings: null,
};
const date = (value) =>
  new Date(value).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
const statusLabel = {
  pending: "Aguardando liberação",
  approved: "Liberado",
  rejected: "Não aprovado",
  scheduled: "Agendada",
  completed: "Realizada",
  missed: "Falta",
  cancelled: "Cancelada",
};
function errorText(error) {
  if (error?.code === "invalid_credentials")
    return "E-mail ou senha incorretos.";
  if (error?.code === "email_not_confirmed")
    return "Confirme seu e-mail antes de entrar.";
  if (error?.status === 429)
    return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  if (error?.code === "23505")
    return "Você já tem uma solicitação pendente para este pacote.";
  if (error?.code === "P0001") return error.message;
  return "Não foi possível concluir. Confira sua conexão e tente novamente. Se persistir, fale com o especialista.";
}

export function CloudStudentPortal() {
  const requestedPackage =
    new URLSearchParams(location.search).get("pacote") || "";
  const licensedSignup = location.pathname.replace(/\/$/, "") === '/habilitados';
  const [meetingSlot,setMeetingSlot]=useState(null),[meetingPoint,setMeetingPoint]=useState('');
  const signup = licensedSignup || location.pathname.replace(/\/$/, "") === "/cadastro";
  const [session, setSession] = useState(null);
  const [acceptedUser,setAcceptedUser]=useState(null);
  const [ready, setReady] = useState(false);
  const [recovery, setRecovery] = useState(
    new URLSearchParams(location.search).get("recuperar") === "1",
  );
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    category: readPlanChoice(location.search)?.category.id || "B",
    password: "",
    confirm: "",
    terms: false,
    licensedConfirmed: false,
  });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState(empty);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selectedTab, setTab] = useState(requestedPackage || new URLSearchParams(location.search).get('catalogo') === '1' || new URLSearchParams(location.search).get("checkout") === "teste" ? "Comprar aulas" : "Início");
  const journeyLocked = Boolean(data.student && journeyPortalLocked(data.student));
  const isLicensed=Boolean(data.student?.licensed_driver);
  const tab = isLicensed&&!licensedPages.includes(selectedTab)?'Início':journeyLocked && !['Comprar aulas','Meu perfil'].includes(selectedTab) ? "Minha jornada CNH" : selectedTab;
  const [day, setDay] = useState("");
  const [category, setCategory] = useState("B");
  useEffect(()=>{setMeetingSlot(null);setMeetingPoint('');},[category,day]);
  const [paymentRequestId, setPaymentRequestId] = useState(null);
  const [slots, setSlots] = useState(null);
  const [slotLoading, setSlotLoading] = useState(false);
  const version = useRef(0);
  const identity = useRef(null);
  const slotsVersion = useRef(0);
  const lock = useRef(false);
  const refreshCount = useRef(0);

  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return;
    }
    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, next) => {
        if (identity.current !== next?.user.id) {
          version.current++;
          identity.current = next?.user.id;
          setData(empty);
          setPaymentRequestId(null);
        }
        slotsVersion.current++;
        setSlots(null);
        setSession(next);
        setReady(true);
        if (!next) setData(empty);
        if (event === "PASSWORD_RECOVERY") setRecovery(true);
      },
    );
    return () => listener.subscription.unsubscribe();
  }, []);

  async function refresh(userId, silent = false) {
    if (silent && refreshCount.current > 0) return;
    refreshCount.current++;
    const current = ++version.current;
    if (!silent) { setLoading(true); setFailed(false); }
    try {
      const responses = await Promise.all([
        supabase
          .from("students")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle(),
        supabase
          .from("packages")
          .select("id,slug,name,category,audience,experience_level,lessons_a,lessons_b,price_cents,card_total_cents,card_installments,pricing_demo")
          .eq("active", true),
        supabase.from("credit_grants").select("student_id,lessons_a,lessons_b"),
        supabase
          .from("lessons")
          .select("id,student_id,category,starts_at,ends_at,status,meeting_point")
          .order("starts_at"),
        supabase
          .from("package_requests")
          .select("*"),
        supabase.from("site_settings").select("whatsapp,ai_enabled").single(),
      ]);
      const bad = responses.find((r) => r.error);
      if (bad) throw bad.error;
      if (current !== version.current) return;
      const student = responses[0].data;
      setData({
        student,
        packages: responses[1].data,
        credits: responses[2].data.filter((r) => r.student_id === student?.id),
        lessons: responses[3].data.filter((r) => r.student_id === student?.id),
        requests: responses[4].data.filter((r) => r.student_id === student?.id),
        settings: responses[5].data,
      });
    } catch (error) {
      if (current === version.current && !silent) {
        setFailed(true);
        setData(empty);
        setMessage(errorText(error));
      }
    } finally {
      refreshCount.current--;
      if (current === version.current && !silent) setLoading(false);
    }
  }
  useEffect(() => {
    if (session?.user.id) refresh(session.user.id);
  }, [session?.user.id]);
  useEffect(() => {
    if (!session?.user.id || loading || failed) return;
    const sync = () => { if (document.visibilityState === 'visible' && !lock.current) refresh(session.user.id, true); };
    const timer = setInterval(sync, 15000);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => { clearInterval(timer); window.removeEventListener('focus', sync); document.removeEventListener('visibilitychange', sync); };
  }, [session?.user.id, loading, failed]);
  useEffect(() => {
    const current = ++slotsVersion.current;
    setSlots(null);
    if (!day || !session || tab !== "Agendar aula") {
      setSlotLoading(false);
      return;
    }
    setSlotLoading(true);
    supabase
      .rpc("available_slots", { p_day: day, p_category: category })
      .then(({ data: result, error }) => {
        if (current !== slotsVersion.current) return;
        setSlotLoading(false);
        if (error) setMessage(errorText(error));
        else setSlots(result);
      })
      .catch((error) => {
        if (current === slotsVersion.current) {
          setSlotLoading(false);
          setMessage(errorText(error));
        }
      });
    return () => {
      slotsVersion.current++;
    };
  }, [day, category, tab, session?.user.id]);

  async function action(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function submit(event) {
    event.preventDefault();
    action(async () => {
      if ((signup || recovery) && form.password !== form.confirm) {
        setMessage("As senhas precisam ser iguais.");
        return;
      }
      if (recovery) {
        const { error } = await supabase.auth.updateUser({
          password: form.password,
        });
        if (error) throw error;
        setRecovery(false);
        history.replaceState(null, "", "/aluno");
        setMessage("Senha atualizada.");
      } else if (signup) {
        if(!form.terms){setMessage('Leia e aceite os Termos e Condições para criar sua conta.');return;}
        if(licensedSignup&&!form.licensedConfirmed){setMessage('Confirme que já possui habilitação para a categoria escolhida.');return;}
        const phone = form.phone.replace(/\D/g, "");
        if (!form.name.trim() || !/^\d{10,13}$/.test(phone)) {
          setMessage("Informe nome e WhatsApp com DDD.");
          return;
        }
        const { error, data: result } = await supabase.auth.signUp({
          email: form.email.trim(),
          password: form.password,
          options: {
            emailRedirectTo: `${location.origin}/aluno${location.search}`,
            data: { name: form.name.trim(), phone, category: form.category, terms_version: TERMS_VERSION, terms_accepted: true, licensed_driver: licensedSignup&&form.licensedConfirmed },
          },
        });
        if (error) throw error;
        // Supabase can return an obfuscated user for an already registered email.
        // Count only a new identity; this event does not mean email is confirmed.
        if (result.user?.identities?.length) trackLanding("signup_complete");
        setMessage(
          result.session
            ? "Cadastro criado! Escolha suas aulas para começar."
            : "Confira seu e-mail para confirmar o cadastro. Se já tem conta, entre pela área do aluno.",
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: form.email.trim(),
          password: form.password,
        });
        if (error) throw error;
      }
      setForm((f) => ({ ...f, password: "", confirm: "" }));
    });
  }
  const field = (name, label, type = "text", extra = {}) => (
    <label className="block" key={name}>
      {label}
      <input
        className="mt-1 w-full"
        type={type}
        name={name}
        required
        value={form[name]}
        onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))}
        {...extra}
      />
    </label>
  );
  const available = (cat) =>
    data.credits.reduce(
      (sum, r) => sum + (cat === "A" ? r.lessons_a : r.lessons_b),
      0,
    ) -
    data.lessons.filter((l) => l.category === cat && l.status !== "cancelled")
      .length;
  const contact = whatsappUrl(
    data.settings?.whatsapp || "5512996225250",
    "Olá! Preciso de ajuda na área do aluno.",
  );
  const canUse = session && data.student?.active && !loading && !failed;
  const pendingRequests = data.requests.filter((r) => r.status === "pending");
  const hasCredit = available("A") > 0 || available("B") > 0;
  const hasLessons = data.lessons.some(l => l.status !== "cancelled");
  const starting = !hasCredit && !hasLessons && !data.credits.length;
  const initialCategory = data.packages.find(p => p.id === requestedPackage || p.slug === requestedPackage)?.category || readPlanChoice(location.search)?.category.id || "";
  const audiencePackages=data.packages.filter(p=>(p.audience==='licensed')===isLicensed);
  const startView = <StudentStart packages={audiencePackages} requests={data.requests}
    initialCategory={initialCategory} contact={whatsappUrl(data.settings?.whatsapp || "5512996225250", "Olá! Quero ajuda para escolher e combinar meu pacote de aulas.")}
    onRequested={async (id) => { setPaymentRequestId(id); await refresh(session.user.id); setTab("Início"); setMessage("Recebemos seu interesse. Acompanhe os próximos passos abaixo."); }} />;

  if(session && !recovery && data.student?.active && acceptedUser!==session.user.id)return <TermsGate key={session.user.id} onAccepted={()=>setAcceptedUser(session.user.id)}/>;
  const showLicensedLanding=licensedSignup&&!session&&!recovery;
  return (
    <main className={`portal-shell student-shell student-redesign min-h-screen bg-slate-50 pb-28 text-slate-900 ${showLicensedLanding?'licensed-landing':''}`}>
      <header className="border-b bg-white">
        <div className="container flex flex-wrap items-center justify-between gap-4 py-5">
          <Brand /><span className="portal-area-title">Área do aluno</span>
          {canUse && <div className="student-header-actions">{!isLicensed&&<button aria-label="Abrir notificações" onClick={() => setTab("Notificações")}><Bell size={19}/></button>}<button onClick={() => setTab("Meu perfil")} aria-label="Abrir meu perfil"><UserRound size={19}/><span>{data.student.name.split(" ")[0]}</span></button></div>}
          <a href="/" className="text-sm font-semibold">
            Voltar ao site
          </a>
          {session && (
            <button
              disabled={busy}
              onClick={() =>
                action(async () => {
                  const { error } = await supabase.auth.signOut();
                  if (error) throw error;
                  setRecovery(false);
                  setMessage("");
                })
              }
              className="text-sm font-bold"
            >
              Sair
            </button>
          )}
        </div>
      </header>
      <div className="container py-8">
        {message && (
          <p
            role="status"
            className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm"
          >
            {message}
          </p>
        )}
        {!supabase ? (
          <p>Conexão não configurada. Entre em contato com a equipe.</p>
        ) : !ready ? (
          <p role="status">Verificando acesso…</p>
        ) : !session || recovery ? (
          <div className={showLicensedLanding?'licensed-signup-layout':''}>
          {showLicensedLanding&&<LicensedIntro/>}
          <section id="cadastro-habilitado" className={`admin-card mx-auto max-w-md ${showLicensedLanding?'licensed-form':''}`}>
            {showLicensedLanding?<><h2>Preencha o cadastro abaixo</h2><p className="licensed-form-note">É gratuito e não gera cobrança.</p></>:<><p className="eyebrow">ÁREA DO ALUNO</p><h1 className="mt-3 text-3xl font-extrabold">
              {recovery
                ? "Crie sua nova senha"
                : signup
                  ? licensedSignup ? "Volte a dirigir com confiança" : "Seu primeiro passo começa aqui"
                  : "Bom ter você de volta"}
            </h1></>}
            {!recovery && !licensedSignup && <PlanChoice />}
            {signup && !recovery && (
              <p className="mt-3 text-sm text-slate-600">
                Cadastro gratuito. Contrate aulas quando estiver pronto.
              </p>
            )}
            {recovery && !session ? (
              <p className="mt-5">
                Abra o link enviado ao seu e-mail. Se expirou,{" "}
                <a href="/aluno" className="text-green-700 underline">
                  solicite outro na tela de login
                </a>
                .
              </p>
            ) : (
              <form onSubmit={submit} className="mt-6 space-y-4">
                {signup && !recovery && (
                  <>
                    {field("name", "Nome completo", "text", {
                      maxLength: 120,
                      autoComplete: "name",
                    })}
                    {field("phone", "WhatsApp com DDD", "tel", {
                      maxLength: 20,
                      autoComplete: "tel",
                    })}
                    <label className="block">
                      Categoria
                      <select
                        value={form.category}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, category: e.target.value }))
                        }
                      >
                        <option value="A">A — Moto</option>
                        <option value="B">B — Carro</option>
                        <option value="A+B">A+B — Carro e moto</option>
                      </select>
                    </label>
                  </>
                )}
                {!recovery &&
                  field("email", "E-mail", "email", {
                    autoComplete: "username",
                  })}
                {field(
                  "password",
                  recovery ? "Nova senha" : "Senha",
                  "password",
                  {
                    minLength: signup || recovery ? 8 : 1,
                    autoComplete:
                      signup || recovery ? "new-password" : "current-password",
                  },
                )}
                {(signup || recovery) &&
                  field("confirm", "Confirme a senha", "password", {
                    minLength: 8,
                    autoComplete: "new-password",
                  })}
                {signup&&!recovery&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={form.terms} onChange={e=>setForm(f=>({...f,terms:e.target.checked}))}/><span>Li e aceito os <a href="/termos" target="_blank" rel="noopener noreferrer" className="font-bold text-green-800 underline">Termos e Condições</a>.</span></label>}
                {licensedSignup&&!recovery&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={form.licensedConfirmed} onChange={e=>setForm(f=>({...f,licensedConfirmed:e.target.checked}))}/>Declaro que já possuo CNH válida para a categoria escolhida e quero aulas de reforço.</label>}
                <button disabled={busy} className="btn btn-green w-full">
                  {busy
                    ? "Aguarde…"
                    : recovery
                      ? "Salvar senha"
                      : signup
                        ? "Criar conta grátis"
                        : "Entrar"}
                </button>
              </form>
            )}
            {!signup && !recovery && (
              <button
                disabled={busy}
                className="mt-5 text-sm font-bold text-green-700"
                onClick={() =>
                  action(async () => {
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
                      setMessage("Preencha seu e-mail para recuperar a senha.");
                      return;
                    }
                    const { error } = await supabase.auth.resetPasswordForEmail(
                      form.email.trim(),
                      { redirectTo: `${location.origin}/aluno?recuperar=1` },
                    );
                    if (error) throw error;
                    setMessage(
                      "Se houver uma conta com esse e-mail, você receberá as instruções de recuperação.",
                    );
                  })
                }
              >
                Esqueci minha senha
              </button>
            )}
            <p className="mt-6 text-sm">
              <a
                className="font-bold text-green-700"
                href={signup ? licensedSignup?'/aluno?publico=habilitados':`/aluno${location.search}` : new URLSearchParams(location.search).get('publico')==='habilitados'?'/habilitados':`/cadastro${location.search}`}
              >
                {signup
                  ? "Já tenho conta. Entrar"
                  : "Ainda não tenho conta. Cadastrar"}
              </a>
            </p>
          </section>
          {showLicensedLanding&&<LicensedServices/>}
          </div>
        ) : (
          <>
            {!journeyLocked && !isLicensed && <PlanChoice />}
            <div className="student-page-heading">
            <h1 className="text-3xl font-extrabold">
              {data.student
                ? `Olá, ${data.student.name.split(" ")[0]}`
                : "Área do aluno"}
            </h1>
            <p className="mt-2 text-slate-600">
              {isLicensed?'Seus pacotes, pagamentos e aulas em um só lugar.':'Sua preparação, um passo de cada vez.'}
            </p>
            <button
              className="mt-3 text-sm font-semibold text-green-700"
              disabled={loading || busy}
              onClick={() => refresh(session.user.id)}
            >
              Atualizar informações
            </button>
            </div>
            {loading ? (
              <p role="status" className="mt-6">
                Carregando seus dados…
              </p>
            ) : failed ? (
              <p className="mt-6">
                Não conseguimos carregar sua conta. Tente atualizar.
              </p>
            ) : !data.student ? (
              <p className="mt-6">
                Seu perfil de aluno não foi encontrado. Fale com a equipe para
                concluir o cadastro.
              </p>
            ) : !data.student.active ? (
              <p className="mt-6">
                Seu cadastro está inativo. Fale com a equipe.
              </p>
            ) : (
              <>
                <nav
                  aria-label="Área do aluno"
                  className="portal-nav my-6 flex flex-wrap gap-2"
                >
                  <StudentIdentity student={data.student}/>
                  {(isLicensed?licensedPages:studentPages).map((name) => (
                    <button
                      key={name}
                      disabled={journeyLocked && !['Minha jornada CNH','Comprar aulas','Meu perfil'].includes(name)}
                      title={journeyLocked && !['Minha jornada CNH','Comprar aulas','Meu perfil'].includes(name) ? "Conclua Minha jornada CNH até o envio da LADV para liberar esta área." : undefined}
                      onClick={() => {
                        setTab(name);
                        setMessage("");
                      }}
                      className={`rounded-xl px-4 py-3 text-sm font-bold ${tab === name ? "bg-slate-900 text-white" : "border bg-white"}`}
                      aria-current={tab === name ? "page" : undefined}
                    >
                      <PortalNavIcon name={name}/><span>{name}</span>
                    </button>
                  ))}
                  <StudentSupport contact={contact} compact/>
                </nav>
                {tab === "Início" && (isLicensed?<LicensedDashboard data={data} available={available} onNavigate={setTab}/>:<StudentDashboard data={data} available={available} onNavigate={setTab}/>)}
                {tab !== "Início" && <div className="student-section-heading"><p>SEU ESPAÇO HABILITA+</p><h1>{tab}</h1></div>}
                {tab === "Meus pacotes" && <StudentPackageSummary requests={data.requests} remaining={Math.max(0, available("A") + available("B"))} onBuy={() => setTab("Comprar aulas")}/>}
                {tab === "Minha jornada CNH" && <StudentJourney student={data.student} lessons={data.lessons} onSaved={() => refresh(session.user.id, true)}/>}
                {tab === "Meu progresso" && <StudentProgress lessons={data.lessons} onHistory={() => setTab("Histórico de aulas")}/>}
                {tab === "Pagamentos" && <StudentPayments requests={data.requests}/>}
                {tab === "Notificações" && <StudentUpdates requests={data.requests}/>}
                {tab === "Suporte" && <StudentSupport contact={contact}/>}
                {tab === "Comprar aulas" && (
                  <>
                    <StudentRequests requests={data.requests} />
                    <>
                    <p className="mb-5 text-sm text-slate-600">
                      Solicitar não gera cobrança. A equipe confirma as
                      condições e libera os créditos após análise.
                    </p>
                        <StudentPackageCatalog
                          packages={audiencePackages}
                          licensed={isLicensed}
                          requests={data.requests}
                          initialCategory={initialCategory}
                          onRequested={async (id) => {
                            setPaymentRequestId(id);
                            await refresh(session.user.id);
                            setMessage(
                              "Solicitação enviada. Aguarde a liberação pela equipe.",
                            );
                          }}
                        />
                    </>
                  </>
                )}
                {tab === "Minha agenda" && <StudentMonth lessons={data.lessons} onAgenda={() => setTab("Agendar aula")}/>}
                {["Minha agenda", "Histórico de aulas"].includes(tab) && (
                  <StudentLessons
                    key={tab}
                    initialFilter={tab === "Histórico de aulas" ? "Histórico" : "Próximas"}
                    hideFilters
                    lessons={data.lessons}
                    busy={busy}
                    onCancel={(l) => {
                      if (
                        !window.confirm(
                          "Cancelar esta aula e devolver o crédito disponível?",
                        )
                      )
                        return;
                      action(async () => {
                        const { error } = await supabase.rpc(
                          "cancel_my_lesson",
                          { p_lesson: l.id },
                        );
                        if (error) throw error;
                        await refresh(session.user.id);
                        setMessage(
                          "Aula cancelada. Crédito disponível novamente.",
                        );
                      });
                    }}
                  />
                )}
                {tab === "Meu perfil" && (
                  <div className="space-y-4">
                  <StudentLicenseChoice student={data.student} onSaved={() => refresh(session.user.id)} />
                  <CloudProfileEditor
                    student={data.student}
                    email={session.user.email}
                    onSaved={() => refresh(session.user.id)}
                  />
                  </div>
                )}
                {tab === "Agendar aula" && (
                  <div className="admin-card">
                    {!canBookJourney(data.student, category) && <div className="mb-4 rounded-xl bg-amber-50 p-4 text-sm"><p>Antes de agendar, conclua as etapas anteriores e confirme sua LADV e a declaração de veracidade. Se já é habilitado, informe isso em Meu perfil para agendar aulas de reforço.</p><button className="mt-2 font-bold underline" onClick={() => setTab('Minha jornada CNH')}>Atualizar minha jornada CNH</button></div>}
                    <BookingRules readOnly />
                    <p className="my-4 rounded-xl bg-green-50 p-4 font-semibold text-green-800">Aulas disponíveis para agendar: {Math.max(0, available('B'))} de carro · {Math.max(0, available('A'))} de moto.</p>
                    <h2 className="text-xl font-bold">
                      Escolha um horário livre
                    </h2>
                    <p className="my-3 text-sm text-slate-600">
                      Horário de Brasília. Cada reserva utiliza um crédito da
                      categoria.
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label>
                        Categoria
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                        >
                          <option value="A">A — Moto</option>
                          <option value="B">B — Carro</option>
                        </select>
                      </label>
                      <label>
                        Dia
                        <input
                          type="date"
                          value={day}
                          onChange={(e) => setDay(e.target.value)}
                        />
                      </label>
                    </div>
                    {available(category) <= 0 && (
                      <p className="mt-4 text-amber-800">
                        Você pode consultar horários, mas precisa de créditos
                        para confirmar.
                      </p>
                    )}
                    {slotLoading ? (
                      <p className="mt-4" role="status">
                        Buscando horários…
                      </p>
                    ) : slots?.length === 0 ? (
                      <p className="mt-4">
                        Não há horários livres nessa data. Escolha outro dia ou
                        fale com a equipe.
                      </p>
                    ) : (
                      <div className="mt-5 flex flex-wrap gap-3">
                        {slots?.map((s) => (
                          <button
                            className="btn btn-green"
                            key={s.id}
                            disabled={
                              busy ||
                              !canUse ||
                              !canBookJourney(data.student, category) ||
                              available(category) <= 0 ||
                              !data.student.category.includes(category)
                            }
                            onClick={() => {setMeetingPoint('');setMeetingSlot(s);}}
                          >
                            Escolher {date(s.starts_at)}
                          </button>
                        ))}
                        {meetingSlot&&<div className="w-full rounded-xl border p-4"><h3 className="font-bold">Confirmar aula de {category==='A'?'moto':'carro'} · {date(meetingSlot.starts_at)}</h3><MeetingPointPicker key={meetingSlot.id} slot={meetingSlot.id} value={meetingPoint} onChange={setMeetingPoint}/><button className="btn btn-green" disabled={busy||!meetingPoint||!canUse||!canBookJourney(data.student,category)||available(category)<=0} onClick={()=>action(async()=>{
                          const {data:lessonId,error}=await supabase.rpc('book_lesson',{p_student:data.student.id,p_slot:meetingSlot.id,p_point:meetingPoint});
                          if(!error&&!lessonId)throw new Error('Agendamento sem confirmação. Confira Minha agenda antes de tentar novamente.');
                          if(error)throw error;setMeetingSlot(null);setMeetingPoint('');setSlots(null);await refresh(session.user.id);setTab('Minha agenda');setMessage('Aula agendada com o ponto de encontro escolhido.');
                        })}>Confirmar agendamento</button></div>}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
        <a
          href={contact}
          target="_blank"
          rel="noreferrer"
          className="btn btn-green mt-8"
        >
          Falar pelo WhatsApp
        </a>
      </div>
      {session?.user.id && !recovery && !isLicensed && <StudentEnrollmentEntry key={session.user.id} student={data.student}/>}
      {canUse && paymentRequestId && data.requests.find(r => r.id === paymentRequestId) && <ManualPayment
        key={paymentRequestId} request={data.requests.find(r => r.id === paymentRequestId)} autoOpen onClose={() => setPaymentRequestId(null)}/>}
    </main>
  );
}
