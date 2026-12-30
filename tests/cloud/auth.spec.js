import { test, expect } from "@playwright/test";
import {readFile} from 'node:fs/promises';

test('agenda em PDF inclui somente aulas agendadas do aluno selecionado',async({page})=>{
  await mock(page,false,true);
  const lesson={student_id:'student1',category:'B',status:'scheduled',starts_at:'2026-12-22T12:00:00Z',ends_at:'2026-12-22T12:50:00Z',instructor_id:'instructor1',vehicle_id:'vehicle1'};
  await page.route('**/rest/v1/lessons*',r=>r.fulfill({json:[
    {...lesson,id:'1',meeting_point:{name:'Parque Sul'}},
    {...lesson,id:'2',student_id:'other',meeting_point:{name:'Outro aluno'}},
    {...lesson,id:'3',status:'cancelled',meeting_point:{name:'Cancelada'}},
    {...lesson,id:'4',starts_at:'2026-12-21T12:00:00Z',ends_at:'2026-12-21T12:50:00Z',meeting_point:{name:'Centro'}}
  ]}));
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Alunos',exact:true}).click();
  await page.getByLabel('Buscar aluno').fill('Teste');
  await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
  await page.getByText('Gerar agenda em PDF').click();
  await expect(page.getByText(/2 aulas agendadas · Agenda-/)).toBeVisible();
  const pending=page.waitForEvent('download');
  await page.getByText('Baixar PDF',{exact:true}).click();
  const pdf=await readFile(await (await pending).path(),'latin1');
  expect(pdf).toMatch(/^%PDF-.*Centro.*Parque Sul/s);
  expect(pdf).not.toMatch(/Outro aluno|Cancelada/);
  expect(pdf).toContain('09:00');
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'canShare',{value:()=>true});
    Object.defineProperty(navigator,'share',{value:async({files})=>{window.shared=files[0].type;}});
  });
  await page.getByText('Compartilhar PDF').click();
  expect(await page.evaluate(()=>window.shared)).toBe('application/pdf');
  await page.getByRole('button',{name:'Fechar ficha'}).click();
  await page.getByRole('button',{name:'Agenda',exact:true}).click();
  await page.getByLabel('Filtrar agenda por aluno').selectOption('student1');
  await page.getByText('Gerar agenda em PDF').click();
  const preview=page.getByRole('region',{name:'Agenda em PDF'});
  await expect(preview.getByRole('listitem')).toHaveCount(2);
  await expect(preview.getByRole('listitem').first()).toContainText('Centro');
  await expect(preview.getByRole('listitem').last()).toContainText('Parque Sul');
  for(const [status,count] of [['cancelled',1],['',3],['scheduled',2]]){
    await page.getByLabel('Status das aulas').selectOption(status);
    await expect(preview.getByText('Baixar PDF')).toHaveCount(0);
    await preview.getByText('Gerar agenda em PDF').click();
    await expect(preview.getByRole('listitem')).toHaveCount(count);
    await expect(preview).not.toContainText('Outro aluno');
    if(status!=='scheduled') await expect(preview).toContainText('Cancelada');
  }
});

test('pontos de encontro exige escolha e salva local da aula',async({page})=>{
 await mock(page);let booked=null;
 const point={id:'point1',name:'Praça de encontro',address:'Rua de teste, 10',maps_url:'https://maps.app.goo.gl/example',instructions:'Entrada principal'};
 const slot={id:'slot1',starts_at:'2027-01-20T12:00:00Z',ends_at:'2027-01-20T12:50:00Z'};
 await page.route('**/rest/v1/terms_acceptances*',r=>r.fulfill({json:[{version:'2026-11-07'}]}));
 await page.route('**/rest/v1/credit_grants*',r=>r.fulfill({json:[{student_id:'student1',lessons_b:2,lessons_a:0}]}));
 await page.route('**/rest/v1/rpc/available_slots',r=>r.fulfill({json:[slot]}));
 await page.route('**/rest/v1/rpc/meeting_point_options',r=>r.fulfill({json:[point,{...point,id:'point2',name:'Outro ponto'}]}));
 await page.route('**/rest/v1/rpc/book_lesson',r=>{booked=r.request().postDataJSON();return r.fulfill({json:'lesson1'});});
 await page.route('**/rest/v1/lessons*',r=>r.fulfill({json:booked?[{id:'lesson1',student_id:'student1',category:'B',status:'scheduled',...slot,meeting_point:point}]:[]}));
 await page.goto('/aluno');await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true}).click();
 await page.getByLabel('Dia',{exact:true}).fill('2027-01-20');await page.getByRole('button',{name:/^Escolher /}).click();
 await expect(page.getByRole('button',{name:'Confirmar agendamento',exact:true})).toBeDisabled();
 expect(booked).toBeNull();await page.getByLabel('Ponto de encontro',{exact:true}).selectOption('point1');
 await expect(page.getByRole('link',{name:/Ver no Google Maps/})).toHaveAttribute('href',point.maps_url);
 await page.getByRole('button',{name:'Confirmar agendamento',exact:true}).click();
 await expect.poll(()=>booked?.p_point).toBe('point1');
 await expect(page.getByText('Ponto de encontro: Praça de encontro',{exact:true})).toBeVisible();
 await verifyInstructorAgenda(page,{...slot,id:'lesson1',student_id:booked.p_student,category:'B',status:'scheduled',meeting_point:point});
});

test('pontos de encontro admin cadastra período e categoria',async({page})=>{
 await mock(page,false,true);let saved;
 await page.route('**/rest/v1/meeting_points*',r=>{if(r.request().method()==='POST'){saved=r.request().postDataJSON();return r.fulfill({json:null});}return r.fulfill({json:saved?[{...saved,id:'point1'}]:[]});});
 await page.goto('/admin');await page.getByLabel('E-mail administrativo').fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Pontos de encontro',exact:true}).click();
 await page.getByLabel('Nome do ponto').fill('Praça');await page.getByLabel('Endereço e bairro').fill('Rua de teste, Centro');await page.getByLabel('Link do Google Maps').fill('https://maps.app.goo.gl/example');await page.getByLabel('Instrutor',{exact:true}).selectOption('instructor1');
 await page.getByRole('button',{name:'Salvar ponto',exact:true}).click();await expect.poll(()=>saved?.name).toBe('Praça');expect(saved.category).toBe('B');expect(saved.weekdays).toEqual([1,2,3,4,5]);await expect(page.getByText('Ponto de encontro: Praça',{exact:true})).toBeVisible();
});

test('habilitados admin salva público do pacote',async({page})=>{
 await mock(page,false,true);let saved;
 await page.route('**/rest/v1/packages*',r=>{
  if(r.request().method()==='POST'){saved=r.request().postDataJSON();return r.fulfill({json:null});}
  return r.fulfill({json:saved?[{...saved,id:'licensed-pack'}]:[]});
 });
 await page.goto('/admin');
 await page.getByLabel('E-mail administrativo').fill('admin@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Catálogo',exact:true}).click();
 await page.getByRole('button',{name:'Cadastrar aula avulsa'}).click();
 await page.getByLabel('Público do pacote').selectOption('licensed');
 await expect(page.getByLabel('Tipo de experiência')).toHaveCount(0);
 await page.getByLabel('Nome',{exact:true}).fill('Reforço para habilitados');
 await page.getByLabel('Preço à vista (R$)').fill('120');
 await page.getByLabel('Valor total parcelado (R$)').fill('130');
 await page.getByRole('button',{name:'Salvar no site'}).click();
 await expect(page.getByRole('heading',{name:'Reforço para habilitados'})).toBeVisible();
 expect(saved.audience).toBe('licensed');
});

test('habilitados cadastro envia declaração e público específico',async({page})=>{
 await mock(page);
 let submitted;
 await page.route('**/auth/v1/signup*',r=>{submitted=r.request().postDataJSON();return r.fulfill({json:{user,session:null}});});
 await page.goto('/habilitados');
 await expect(page.getByRole('heading',{name:'Volte a dirigir com confiança'})).toBeVisible();
 await page.getByLabel('Nome completo').fill('Aluno Reforço');
 await page.getByLabel('WhatsApp com DDD').fill('12999999999');
 await page.getByLabel('E-mail',{exact:true}).fill('reforco@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByLabel('Confirme a senha').fill('senha-teste-123');
 await page.getByLabel(/Li e aceito/).check();
 await page.getByRole('button',{name:'Criar conta grátis'}).click();
 expect(submitted).toBeUndefined();
 await page.getByLabel(/Declaro que já possuo CNH/).check();
 await page.getByRole('button',{name:'Criar conta grátis'}).click();
 await expect.poll(()=>submitted?.data?.licensed_driver).toBe(true);
 expect(submitted.data.terms_accepted).toBe(true);
});

for(const licensed of [true,false])test(`habilitados painel e catálogo separados ${licensed}`,async({page})=>{
 await mock(page);
 await page.route('**/rest/v1/terms_acceptances*',r=>r.fulfill({json:[{version:'2026-11-07'}]}));
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:{id:'student1',name:'Aluno',active:true,category:'B',licensed_driver:licensed,onboarding_steps:{}}}));
 await page.route('**/rest/v1/packages*',r=>r.fulfill({json:[
  {id:'p1',name:'Pacote primeira CNH',category:'B',audience:'first_license',experience_level:'experiencia',lessons_b:2,lessons_a:0,price_cents:30000},
  {id:'p2',name:'Pacote reforço habilitados',category:'B',audience:'licensed',lessons_b:2,lessons_a:0,price_cents:40000}
 ]}));
 await page.goto('/aluno');await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 const nav=page.getByRole('navigation',{name:'Área do aluno'});
 if(licensed){
  await expect(page.getByRole('heading',{name:'Mais prática para dirigir com confiança'})).toBeVisible();
  await expect(nav.getByRole('button',{name:'Minha jornada CNH',exact:true})).toHaveCount(0);
  await expect(nav.getByRole('button',{name:'Agendar aula',exact:true})).toBeEnabled();
 }else await expect(nav.getByRole('button',{name:'Agendar aula',exact:true})).toBeDisabled();
 await nav.getByRole('button',{name:'Comprar aulas',exact:true}).click();
 await expect(page.getByRole('heading',{name:licensed?'Pacote reforço habilitados':'Pacote primeira CNH',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:licensed?'Pacote primeira CNH':'Pacote reforço habilitados',exact:true})).toHaveCount(0);
});

test('vídeo da jornada abre popup e fecha removendo reprodução',async({page})=>{
 await mock(page);
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:{id:'student1',name:'Aluno',active:true,category:'B',licensed_driver:false,onboarding_steps:{}}}));
 await page.route('**/rest/v1/site_settings*',r=>r.fulfill({json:{whatsapp:'5512996225250',commercial_info:{journeyVideos:{initial_application:'https://youtu.be/abcdefghijk',medical:'https://evil.com/video'}}}}));
 let embeds=0;await page.route('https://www.youtube-nocookie.com/**',r=>{embeds++;return r.fulfill({contentType:'text/html',body:'Video mock'});});
 await page.goto('/aluno');await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 const panel=page.locator('#trail-initial_application');
 await expect(panel.getByRole('button',{name:'Assista ao vídeo',exact:true})).toBeVisible();expect(embeds).toBe(0);
 await panel.getByRole('button',{name:'Assista ao vídeo',exact:true}).click();
 const video=page.getByRole('dialog',{name:/Vídeo: Preencha/});await expect(video).toBeVisible();
 await expect(video.locator('iframe')).toHaveAttribute('src','https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&rel=0');
 await page.keyboard.press('Escape');await expect(page.locator('iframe')).toHaveCount(0);
 await panel.getByRole('button',{name:'Assista ao vídeo',exact:true}).click();await video.getByRole('button',{name:'Fechar vídeo',exact:true}).click();await expect(page.locator('iframe')).toHaveCount(0);
 await page.getByRole('button',{name:/Exames médico e psicotécnico/}).click();await expect(page.locator('#trail-medical').getByRole('button',{name:'Assista ao vídeo'})).toHaveCount(0);
});

test('admin salva links de vídeo sem perder Pix e permite remover',async({page})=>{
 await mock(page,false,true);
 let settings={id:true,city:'Caçapava',whatsapp:'5512996225250',ai_enabled:false,commercial_info:{pixCode:'PIX-EXISTENTE',pixReceiver:'Teste',journeyVideos:{initial_application:'https://youtu.be/abcdefghijk'}}};
 const writes=[];
 await page.route('**/rest/v1/site_settings*',r=>{
  if(r.request().method()==='PATCH'){const value=r.request().postDataJSON();writes.push(value);settings={...settings,...value};return r.fulfill({json:{id:true}});}
  return r.fulfill({json:settings});
 });
 await page.goto('/admin');await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Configurações do site',exact:true}).click();
 const field=page.getByLabel('1. Preencha o requerimento inicial — link do vídeo',{exact:true});
 await field.fill('https://evil.com/video');await page.getByRole('button',{name:'Salvar configurações do site',exact:true}).click();await expect(page.getByText(/Vídeo inválido em/)).toBeVisible();expect(writes).toHaveLength(0);
 await field.fill('https://youtu.be/12345678901');await page.getByRole('button',{name:'Salvar configurações do site',exact:true}).click();await expect(page.getByText(/Configurações salvas/)).toBeVisible();
 expect(writes[0].commercial_info.pixCode).toBe('PIX-EXISTENTE');expect(writes[0].commercial_info.journeyVideos.initial_application).toBe('https://www.youtube.com/watch?v=12345678901');
 await field.fill('');await page.getByRole('button',{name:'Salvar configurações do site',exact:true}).click();await expect.poll(()=>writes.length).toBe(2);expect(writes[1].commercial_info.journeyVideos).toEqual({});
});

test('catálogo por experiência abre após login e não libera agenda sem LADV',async({page})=>{
 await mock(page);
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:{id:'student1',name:'Aluno',active:true,category:'B',licensed_driver:false,onboarding_steps:{}}}));
 await page.route('**/rest/v1/packages*',r=>r.fulfill({json:[
  {id:'b1',name:'Básico Carro',category:'B',experience_level:'experiencia',price_cents:29900,lessons_b:2,lessons_a:0},
  {id:'b2',name:'Carro do zero',category:'B',experience_level:'zero',price_cents:80000,lessons_b:8,lessons_a:0},
  {id:'a1',name:'Moto base',category:'A',experience_level:'base',price_cents:40000,lessons_a:4,lessons_b:0},
 ]}));
 await page.goto('/aluno?catalogo=1');
 await expect(page.locator('a[href="/cadastro?catalogo=1"]')).toBeVisible();
 await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 const catalog=page.getByRole('region',{name:'Escolher pacotes por experiência'});
 await expect(catalog).toBeVisible();await expect(catalog.locator('article')).toHaveCount(3);
 await catalog.getByRole('button',{name:'Carro — Categoria B',exact:true}).click();
 await catalog.getByRole('button',{name:'Vou começar do zero',exact:true}).click();
 await expect(catalog.locator('article')).toHaveCount(1);await expect(catalog.locator('article')).toContainText('800,00');
 await catalog.getByRole('button',{name:'Moto — Categoria A',exact:true}).click();await expect(catalog.locator('article')).toHaveCount(0);
 await catalog.getByRole('button',{name:'Limpar filtros',exact:true}).click();await expect(catalog.locator('article')).toHaveCount(3);
 await expect(page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true})).toBeDisabled();
});

test('entrada só aparece ativada, pode fechar e retorna no recarregamento',async({page})=>{
 await mock(page);
 let entry=null;
 await page.route('**/rest/v1/enrollment_entries*',r=>r.fulfill({json:entry}));
 await page.goto('/aluno');
 await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await expect(page.getByRole('navigation',{name:'Área do aluno'})).toBeVisible();
 const popup=page.getByRole('dialog',{name:'Valide sua matrícula na Habilita+'});
 await expect(popup).toHaveCount(0);
 entry={id:'entry1',student_id:'student1',status:'pending',amount_cents:2990,pix_payment:{code:'PIX-TESTE',receiver:'Teste'}};
 await page.reload();await expect(popup).toBeVisible();
 await popup.getByRole('button',{name:'Continuar depois',exact:true}).click();
 await expect(popup).toHaveCount(0);
 await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Minha jornada CNH',exact:true}).click();
 await expect(popup).toHaveCount(0);
 await page.reload();await expect(popup).toBeVisible();
 await page.keyboard.press('Escape');await expect(popup).toHaveCount(0);
 entry={...entry,status:'confirmed'};await page.reload();
 await expect(popup).toHaveCount(0);
 await expect(page.getByText(/Entrada confirmada: você tem/)).toBeVisible();
});

test('entrada abre Pix e comprovante sem liberar a jornada',async({page})=>{
 await mock(page);
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:{id:'student1',name:'Aluno',active:true,category:'B',licensed_driver:false,onboarding_steps:{}}}));
 await page.route('**/rest/v1/enrollment_entries*',r=>r.fulfill({json:{id:'entry1',status:'pending',amount_cents:2990,pix_payment:{code:'PIX-TESTE',receiver:'Teste'}}}));
 let uploads=0;
 await page.route('**/storage/v1/object/enrollment-receipts/**',r=>{uploads++;return r.fulfill({json:{Key:'ok'}});});
 await page.goto('/aluno');
 await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('button',{name:'Pagar entrada de R$ 29,90',exact:true}).click();
 const pix=page.getByRole('dialog',{name:'Pagamento Pix',exact:true});
 await expect(pix.getByLabel('Código ou chave Pix')).toHaveValue('PIX-TESTE');
 await pix.locator('input[type=file]').setInputFiles({name:'comprovante.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 test')});
 await pix.getByRole('button',{name:'Enviar comprovante para análise',exact:true}).click();
 await expect(pix.getByRole('status')).toContainText('Comprovante enviado');expect(uploads).toBe(1);
 await pix.getByRole('button',{name:'Fechar',exact:true}).click();
 await expect(page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true})).toBeDisabled();
});

test('admin ativa entrada, confirma e aplica em pedido pendente',async({page})=>{
 await mock(page,false,true);let entry=null;const calls=[];
 await page.route('**/rest/v1/enrollment_entries*',r=>r.fulfill({json:entry}));
 await page.route('**/rest/v1/rpc/admin_*enrollment_entry',r=>{
  const name=new URL(r.request().url()).pathname.split('/').pop();const args=r.request().postDataJSON();calls.push({name,args});
  if(name==='admin_set_enrollment_entry')entry={id:'entry1',status:args.p_enabled?'pending':'cancelled',amount_cents:2990};
  if(name==='admin_confirm_enrollment_entry')entry={...entry,status:'confirmed'};
  if(name==='admin_apply_enrollment_entry')entry={...entry,applied_request_id:args.p_request};
  return r.fulfill({json:null});
 });
 await page.goto('/admin');
 await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Alunos',exact:true}).click();
 await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
 await page.getByRole('button',{name:'Entrada da matrícula',exact:true}).click();
 const panel=page.getByRole('region',{name:'Gerenciar entrada da matrícula'});
 await panel.getByRole('button',{name:'Ativar cobrança de R$ 29,90',exact:true}).click();
 await expect(panel.getByRole('button',{name:'Confirmar pagamento da entrada',exact:true})).toBeDisabled();
 await panel.getByLabel('Conferência do pagamento',{exact:true}).fill('Recebimento Pix conferido');
 await panel.getByRole('checkbox').check();await panel.getByRole('button',{name:'Confirmar pagamento da entrada',exact:true}).click();
 await expect(panel.getByText('Pagamento confirmado',{exact:true})).toBeVisible();
 page.once('dialog',d=>d.accept());await panel.getByRole('button',{name:'Abater entrada: Pacote Carro',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Ficha do aluno',exact:true})).toHaveCount(0);
 expect(calls.map(c=>c.name)).toEqual(['admin_set_enrollment_entry','admin_confirm_enrollment_entry','admin_apply_enrollment_entry']);
 expect(calls[2].args).toEqual({p_request:'request1'});
});

test('boas-vindas abre ao entrar e recarregar, mas não ao navegar ou atualizar dados',async({page})=>{
 await mock(page,false,false,true);
 const welcome=page.getByRole('dialog',{name:'Boas-vindas à Habilita+',exact:true});
 await page.goto('/aluno');await expect(welcome).toHaveCount(0);
 await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await expect(welcome).toBeVisible();
 await expect(welcome.getByRole('img')).toBeVisible();
 await welcome.getByRole('button',{name:'Fechar e continuar',exact:true}).click();
 await expect(welcome).toHaveCount(0);
 await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Minha jornada CNH',exact:true}).click();
 await page.getByRole('button',{name:'Atualizar informações',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Minha jornada CNH',level:2})).toBeVisible();
 await expect(welcome).toHaveCount(0);
 await page.reload();await expect(welcome).toBeVisible();
 await page.keyboard.press('Escape');await expect(welcome).toHaveCount(0);
 await page.reload();await expect(welcome).toBeVisible();
 await welcome.getByRole('button',{name:'Fechar boas-vindas',exact:true}).click();await expect(welcome).toHaveCount(0);
});

test('falha no arquivo LADV não registra declaração nem libera portal',async({page})=>{
 await mock(page);let submitted=0;
 const keys=['initial_application','theory_course','registration','medical','theory_exam'];
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:{id:'student1',name:'Aluno',active:true,category:'B',licensed_driver:false,onboarding_steps:Object.fromEntries(keys.map(k=>[k,'2026-11-02'])),ladv_documents:{},ladv_confirmations:{}}}));
 await page.route('**/storage/v1/object/student-ladv/**',r=>r.fulfill({status:403,json:{message:'Upload denied'}}));
 await page.route('**/rest/v1/rpc/submit_student_ladv',r=>{submitted++;return r.fulfill({json:null});});
 await page.goto('/aluno');
 await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 const panel=page.getByRole('region',{name:'Documento LADV B',exact:true});
 await panel.locator('input[type=file]').setInputFiles({name:'ladv.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 test')});
 await panel.getByRole('checkbox').check();await panel.getByRole('button',{name:/Enviar LADV/}).click();
 await expect(panel.getByRole('status')).toContainText('Não foi possível concluir o envio');
 await expect(page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true})).toBeDisabled();
 expect(submitted).toBe(0);
});

test('trilha sequencial mantém portal bloqueado até LADV de carro e moto enviada',async({page})=>{
 await mock(page);const uploaded=[];const steps=['initial_application','theory_course','registration','medical','theory_exam'];
 const student={id:'student1',name:'Aluno Teste',active:true,category:'A+B',licensed_driver:false,journey_steps:{},onboarding_steps:{},ladv_documents:{},ladv_confirmations:{}};
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:student}));
 await page.route('**/rest/v1/rpc/complete_student_onboarding_step',r=>{
  const p=r.request().postDataJSON();expect(p.p_truth).toBe(true);
  expect(p.p_step).toBe(steps[Object.keys(student.onboarding_steps).length]);
  student.onboarding_steps[p.p_step]='2026-11-02';if(p.p_step!=='initial_application')student.journey_steps[p.p_step]='completed';return r.fulfill({json:null});
 });
 await page.route('**/storage/v1/object/student-ladv/**',r=>{uploaded.push(decodeURIComponent(new URL(r.request().url()).pathname).split('/student-ladv/')[1]);return r.fulfill({json:{Key:'ok'}});});
 await page.route('**/rest/v1/rpc/submit_student_ladv',r=>{
  const p=r.request().postDataJSON();expect(uploaded).toContain(p.p_path);expect(p.p_path).toContain(`student1/${p.p_category}/`);expect(p.p_truth).toBe(true);
  student.ladv_documents[p.p_category]={path:p.p_path};student.ladv_confirmations[p.p_category]='2026-11-02';return r.fulfill({json:null});
 });
 await page.goto('/aluno?pacote=carro');
 await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Minha jornada CNH',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Minha jornada CNH',level:2})).toBeVisible();
 const trail=page.getByRole('region',{name:'Minha jornada CNH',exact:true});
 await expect(trail.locator('ol > li').nth(3)).toContainText('Exames médico e psicotécnico');
 await expect(trail.locator('ol > li').nth(4)).toContainText('Exame toxicológico');
 await trail.getByRole('button',{name:/Emissão e envio da CNH/}).click();
 const issuance=page.locator('#trail-issuance');
 await expect(issuance).toContainText('CNH Digital: gratuita');await expect(issuance).toContainText('R$ 137,79');
 await expect(issuance).toContainText('Via Pix');await expect(issuance).toContainText('Bancos conveniados');
 await expect(issuance.getByRole('checkbox')).toHaveCount(0);
 await expect(page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:/3 Abra o processo/}).click();
 await expect(page.locator('#trail-registration').getByRole('button',{name:'Declarar conclusão e continuar'})).toBeDisabled();
 await page.getByRole('button',{name:/1 Preencha o requerimento/}).click();
 for(const key of steps){const panel=page.locator(`#trail-${key}`);await expect(panel).toBeVisible();await panel.getByRole('checkbox').check();await panel.getByRole('button',{name:'Declarar conclusão e continuar'}).click();}
 await expect(page.locator('#trail-ladv')).toBeVisible();
 for(const cat of ['A','B']){
  const panel=page.getByRole('region',{name:`Documento LADV ${cat}`,exact:true});
  await panel.locator('input[type=file]').setInputFiles({name:'ladv.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 test')});
  await panel.getByRole('checkbox').check();await panel.getByRole('button',{name:/Enviar LADV/}).click();
  if(cat==='A'){await expect(panel.getByText(/Documento enviado pelo aluno/)).toBeVisible();await expect(page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true})).toBeDisabled();}
 }
 await expect(page.getByRole('navigation',{name:'Área do aluno'})).toBeVisible();
 await page.reload();await expect(page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true})).toBeEnabled();
 expect(uploaded).toHaveLength(2);
});

test('pedido manual inicia diretamente no menu Pedidos com seleção de aluno',async({page})=>{
 await mock(page,false,true);let sent;
 await page.route('**/rest/v1/rpc/admin_add_student_classes',r=>{sent=r.request().postDataJSON();return r.fulfill({json:sent.p_operation});});
 await page.goto('/admin');
 await page.getByLabel('E-mail administrativo').fill('admin@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Pedidos (1)',exact:true}).click();
 await page.getByRole('button',{name:'Lançar pedido manual',exact:true}).click();
 await page.getByRole('combobox',{name:'Aluno do pedido'}).selectOption('student1');
 await page.getByLabel('Quantidade de aulas de carro').fill('3');
 await page.getByLabel('Valor total combinado (R$)').fill('300');
 await page.getByLabel('Motivo / observação').fill('Atendimento presencial');
 await page.getByRole('button',{name:'Salvar lançamento manual'}).click();
 await expect(page.getByRole('button',{name:'Lançar pedido manual',exact:true})).toBeVisible();
 expect(sent).toMatchObject({p_student:'student1',p_package:null,p_lessons_b:3,p_paid:false,p_total:30000});
});

test('admin cadastra aulas sem solicitação, pendentes ou confirmadas, e reutiliza tentativa',async({page})=>{
 await mock(page,false,true);const sent=[];let fail=true;
 await page.route('**/rest/v1/rpc/admin_add_student_classes',r=>{
  sent.push(r.request().postDataJSON());
  if(fail){fail=false;return r.fulfill({status:503,json:{message:'Temporary failure'}});}
  return r.fulfill({json:sent.at(-1).p_operation});
 });
 await page.goto('/admin');
 await page.getByLabel('E-mail administrativo').fill('admin@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Alunos',exact:true}).click();
 await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
 let dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'Adicionar aulas',exact:true}).click();
 await expect(dialog.getByLabel('Status do pagamento')).toHaveValue('pending');
 await dialog.getByLabel('Quantidade de aulas de carro').fill('4');
 await dialog.getByLabel('Quantidade de aulas de moto').fill('2');
 await dialog.getByLabel('Valor total combinado (R$)').fill('600');
 await dialog.getByLabel('Motivo / observação').fill('Cadastro presencial');
 await dialog.getByRole('button',{name:'Salvar lançamento manual'}).click();
 await expect(dialog.getByRole('alert')).toContainText('Tente novamente');
 await dialog.getByRole('button',{name:'Salvar lançamento manual'}).click();
 await expect(dialog).toHaveCount(0);
 expect(sent[0]).toEqual(sent[1]);
 expect(sent[1]).toMatchObject({p_student:'student1',p_package:null,p_lessons_b:4,p_lessons_a:2,p_paid:false,p_total:60000});
 await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
 dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'Adicionar aulas',exact:true}).click();
 await dialog.getByLabel('O que adicionar').selectOption('package');
 await dialog.getByRole('combobox',{name:'Pacote',exact:true}).selectOption('package1');
 await dialog.getByLabel('Status do pagamento').selectOption('paid');
 await dialog.getByLabel('Motivo / observação').fill('Pix conferido no atendimento');
 await dialog.getByRole('checkbox',{name:/Conferi o recebimento/}).check();
 await dialog.getByRole('button',{name:'Salvar lançamento manual'}).click();
 await expect(dialog).toHaveCount(0);
 expect(sent[2]).toMatchObject({p_package:'package1',p_lessons_b:2,p_lessons_a:0,p_paid:true,p_total:29900});
 expect(sent[2].p_operation).not.toBe(sent[1].p_operation);
});

test('saldo liberado pelo admin aparece no aluno e habilita reserva por categoria',async({page})=>{
 await mock(page);let paid=false,booked=false;
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:{id:'student1',name:'Aluno Teste',category:'A+B',active:true,licensed_driver:true}}));
 await page.route('**/rest/v1/credit_grants*',r=>r.fulfill({json:paid?[{student_id:'student1',lessons_a:1,lessons_b:2}]:[]}));
 await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:[{id:'payment1',student_id:'student1',package_name:'Pacote combinado',price_cents:30000,lessons_a:1,lessons_b:2,status:paid?'approved':'pending',payment_confirmed_at:paid?'2026-11-02T12:00:00Z':null}]}));
 await page.route('**/rest/v1/rpc/available_slots',r=>r.fulfill({json:[{id:'slot-paid',starts_at:'2027-02-15T15:00:00Z',ends_at:'2027-02-15T15:50:00Z',instructor_name:'Instrutor Teste'}]}));
 await page.route('**/rest/v1/rpc/book_lesson',r=>{booked=true;expect(r.request().postDataJSON()).toEqual({p_student:'student1',p_slot:'slot-paid'});return r.fulfill({json:null});});
 await page.goto('/aluno');
 await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true}).click();
 await page.getByLabel('Dia',{exact:true}).fill('2027-02-15');
 const slot=page.getByRole('button',{name:/12:00/}).first();
 await expect(slot).toBeDisabled();
 paid=true;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(page.getByText('Aulas disponíveis para agendar: 2 de carro · 1 de moto.',{exact:true})).toBeVisible();
 await expect(slot).toBeEnabled();
 await slot.click();
 expect(booked).toBe(true);
 await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Pagamentos',exact:true}).click();
 await expect(page.getByText(/Pagamento confirmado pela equipe em/)).toBeVisible();
});

test('exclusão definitiva de aluno antigo remove arquivos e libera cadastro',async({page})=>{
 await mock(page,false,true);let rows=[{id:'remove-me',name:'Aluno antigo',active:false,deleted_at:'2026-11-01',category:'B'}],prepared=0,removed=false;
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:rows}));
 await page.route('**/rest/v1/rpc/admin_prepare_student_deletion',r=>{prepared++;expect(r.request().postDataJSON()).toEqual({p_student:'remove-me'});return r.fulfill({json:[{bucket:'student-ladv',path:'remove-me/B/file.pdf'}]});});
 await page.route('**/storage/v1/object/student-ladv',r=>{expect(r.request().method()).toBe('DELETE');removed=true;return r.fulfill({json:[]});});
 await page.route('**/rest/v1/rpc/admin_finish_student_deletion',r=>{expect(removed).toBe(true);rows=[];return r.fulfill({json:null});});
 await page.goto('/admin');await page.getByLabel('E-mail administrativo').fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Alunos',exact:true}).click();
 await page.getByLabel('Situação do cadastro').selectOption('deleted');
 await expect(page.getByRole('heading',{name:'Aluno antigo'})).toBeVisible();
 page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Excluir cadastro',exact:true}).click();expect(prepared).toBe(0);
 page.once('dialog',d=>{expect(d.message()).toContain('conta de login');expect(d.message()).toContain('não pode ser desfeita');return d.accept();});
 await page.getByRole('button',{name:'Excluir cadastro',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Aluno antigo'})).toHaveCount(0);expect(prepared).toBe(1);
});

for (const [kind, menu] of [['instructors','Instrutores'],['packages','Catálogo']]) {
  test(`exclusão de ${kind} confirma, preserva histórico e atualiza lista`, async ({page}) => {
    await mock(page,false,true);
    let rows=[{id:'remove-me',name:'Cadastro para excluir',phone:'12999999999',category:'B',active:true,lessons_b:2,lessons_a:0,price_cents:10000}], calls=0, blocked=true;
    await page.route(`**/rest/v1/${kind}*`,route=>route.fulfill({json:rows}));
    await page.route('**/rest/v1/rpc/admin_delete_registration',route=>{
      calls++;
      expect(route.request().postDataJSON()).toEqual({p_kind:kind,p_id:'remove-me'});
      if(blocked) return route.fulfill({status:400,json:{message:'registration_has_history'}});
      rows=[]; return route.fulfill({json:null});
    });
    await page.goto('/admin');
    await page.getByLabel('E-mail administrativo').fill('admin@example.com');
    await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
    await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
    await page.getByRole('button',{name:menu,exact:true}).click();
    page.once('dialog',dialog=>dialog.dismiss());
    await page.getByRole('button',{name:'Excluir cadastro',exact:true}).click();
    expect(calls).toBe(0);
    page.once('dialog',dialog=>{expect(dialog.message()).toContain('Cadastro para excluir');return dialog.accept();});
    await page.getByRole('button',{name:'Excluir cadastro',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('há registros vinculados');
    await expect(page.getByRole('button',{name:'Excluir cadastro',exact:true})).toHaveCount(1);
    blocked=false;
    page.once('dialog',dialog=>dialog.accept());
    await page.getByRole('button',{name:'Excluir cadastro',exact:true}).click();
    await expect(page.getByRole('button',{name:'Excluir cadastro',exact:true})).toHaveCount(0);
    expect(calls).toBe(2);
  });
}

test('admin cria conta do instrutor sem substituir sua sessão', async ({page}) => {
  await mock(page,false,true);
  let created = false, linked = false, records = [];
  await page.route('**/rest/v1/instructors*', route => {
    if(route.request().method()==='POST') {
      const payload=route.request().postDataJSON();
      expect(payload.password).toBeUndefined();
      records=[payload];
    }
    return route.fulfill({json:records});
  });
  await page.route('**/rest/v1/rpc/admin_check_instructor_email', route => route.fulfill({json:null}));
  await page.route('**/auth/v1/signup*', route => {
    const payload=route.request().postDataJSON();
    expect(payload.email).toBe('novo@example.com');
    expect(payload.password).toBe('SenhaInicial123');
    expect(decodeURIComponent(route.request().url())).toContain('/instrutor?primeiro-acesso=1');
    created=true;
    return route.fulfill({json:{id:'new-user',identities:[{id:'identity'}],email:'novo@example.com'}});
  });
  await page.route('**/rest/v1/rpc/admin_link_instructor', route => {
    expect(route.request().postDataJSON().p_instructor).toBe(records[0].id);
    linked=true; return route.fulfill({json:null});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Instrutores',exact:true}).click();
  await page.getByRole('button',{name:'Cadastrar instrutor'}).click();
  const sessionBefore=await page.evaluate(()=>JSON.stringify(localStorage));
  await page.getByLabel('Nome',{exact:true}).fill('Novo Profissional');
  await page.getByLabel('Criar acesso do instrutor',{exact:true}).check();
  await page.getByLabel('E-mail do instrutor',{exact:true}).fill('novo@example.com');
  await page.getByLabel('Senha inicial',{exact:true}).fill('SenhaInicial123');
  await page.getByRole('button',{name:'Salvar no site'}).click();
  await expect(page.getByText('Instrutor e acesso criados.',{exact:false})).toBeVisible();
  expect(created && linked).toBe(true);
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).toBe(sessionBefore);
});

test('admin cadastra instrutor pelo menu e vincula conta existente', async ({page}) => {
  await mock(page, false, true);
  let instructors = [], linked = false;
  let uploaded = false;
  await page.route('**/storage/v1/object/instructor-photos/**', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().url()).toMatch(/instructor-photos\/[0-9a-f-]+\.png$/);
    uploaded = true;
    return route.fulfill({json:{Key:'photo'}});
  });
  await page.route('**/rest/v1/instructors*', async route => {
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON();
      expect(payload.name).toBe('Instrutor Novo');
      expect(payload.user_id).toBeUndefined();
      expect(payload.photo_url).toMatch(/storage\/v1\/object\/public\/instructor-photos\//);
      instructors = [{...payload,id:'instructor-new'}];
    }
    await route.fulfill({json:instructors});
  });
  await page.route('**/rest/v1/rpc/admin_link_instructor', route => {
    expect(route.request().postDataJSON()).toEqual({p_instructor:'instructor-new',p_email:'instrutor@example.com'});
    linked = true;
    return route.fulfill({json:null});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Instrutores',exact:true}).click();
  await page.getByRole('button',{name:'Cadastrar instrutor'}).click();
  await page.getByLabel('Nome',{exact:true}).fill('Instrutor Novo');
  await page.getByLabel('Foto do instrutor',{exact:true}).setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('bad')});
  await expect(page.getByText('Escolha uma foto JPG, PNG ou WebP de até 5 MB.',{exact:true})).toBeVisible();
  expect(uploaded).toBe(false);
  await page.getByLabel('Foto do instrutor',{exact:true}).setInputFiles({name:'foto.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64')});
  await expect(page.getByAltText('Prévia da foto do instrutor')).toBeVisible();
  await page.getByRole('button',{name:'Salvar no site'}).click();
  await expect(page.getByRole('heading',{name:'Instrutor Novo'})).toBeVisible();
  await page.getByText('Vincular login do instrutor',{exact:true}).click();
  await page.getByLabel('E-mail de acesso de Instrutor Novo').fill('instrutor@example.com');
  await page.getByRole('button',{name:'Vincular acesso',exact:true}).click();
  await expect(page.getByText('Acesso vinculado.',{exact:false})).toBeVisible();
  expect(linked).toBe(true);
  expect(uploaded).toBe(true);
});

test('novo portal do aluno navega nas doze páginas sem inventar progresso', async ({page}, testInfo) => {
  await mock(page);
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  const nav = page.getByRole('navigation',{name:'Área do aluno',exact:true});
  await expect(nav.locator(':scope > button')).toHaveCount(12);
  await expect(page.getByRole('heading',{name:'Olá, Aluno!',exact:true})).toBeVisible();
  await expect(page.getByText('Não informado',{exact:true})).toHaveCount(6);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({path:`artifacts/student-redesign/dashboard-${testInfo.project.name}.png`,fullPage:true});
  for (const title of ['Agendar aula','Minha agenda','Histórico de aulas','Meus pacotes','Comprar aulas','Minha jornada CNH','Meu progresso','Pagamentos','Notificações','Meu perfil','Suporte']) {
    await nav.getByRole('button',{name:title,exact:true}).click();
    await expect(nav.getByRole('button',{name:title,exact:true})).toHaveAttribute('aria-current','page');
    await expect(page.locator('.student-section-heading h1')).toHaveText(title);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await expect(page.getByRole('link',{name:'Abrir WhatsApp',exact:false}).last()).toHaveAttribute('href',/^https:\/\/wa.me/);
  await nav.getByRole('button',{name:'Comprar aulas',exact:true}).click();
  await page.getByRole('button',{name:'Carro — Categoria B',exact:true}).click();
  await page.getByRole('button',{name:'Escolher este pacote',exact:true}).click();
  await expect(page.getByLabel('Forma de pagamento')).toBeVisible();
  await expect(page.getByLabel('Cupom de desconto (opcional)')).toBeVisible();
});

test('painéis responsivos preservam navegação e mostram agenda semanal', async ({page}, testInfo) => {
  await mock(page, false, true);
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await expect(page.getByRole('region',{name:'Agenda da semana',exact:true})).toBeVisible();
  const week = page.getByRole('region',{name:'Agenda da semana',exact:true});
  const currentRange = await week.locator('[aria-live="polite"]').textContent();
  await week.getByRole('button',{name:'Próxima semana',exact:true}).click();
  await expect(week.locator('[aria-live="polite"]')).not.toHaveText(currentRange);
  await week.getByRole('button',{name:'Hoje',exact:true}).click();
  await expect(week.locator('[aria-live="polite"]')).toHaveText(currentRange);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({path:`artifacts/redesign/admin-${testInfo.project.name}.png`,fullPage:true});
  await page.getByRole('button',{name:'Abrir agenda',exact:true}).click();
  await expect(page.getByRole('button',{name:'Agenda',exact:true})).toHaveAttribute('aria-current','page');
  await page.goto('/aluno');
  await expect(page.getByRole('navigation',{name:'Área do aluno',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({path:`artifacts/redesign/aluno-${testInfo.project.name}.png`,fullPage:true});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Sua CNH com segurança e confiança.'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({path:`artifacts/redesign/inicio-${testInfo.project.name}.png`,fullPage:true});
});

test('admin consulta comprovante usando link temporário', async ({page}) => {
  await mock(page, false, true);
  await page.route('**/storage/v1/object/list/package-receipts', route => route.fulfill({json:[{name:'00000000-0000-4000-8000-000000000001.pdf'}]}));
  await page.route('**/storage/v1/object/sign/package-receipts/**', route => {
    expect(route.request().postDataJSON().expiresIn).toBe(60);
    return route.fulfill({json:{signedURL:'/object/sign/package-receipts/request1/test.pdf?token=temporary'}});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Pedidos (1)',exact:true}).click();
  await page.getByText('Consultar comprovantes',{exact:true}).click();
  await page.getByRole('button',{name:'Atualizar comprovantes'}).click();
  await page.getByRole('button',{name:'Preparar comprovante 1'}).click();
  await expect(page.getByRole('link',{name:'Abrir comprovante (link válido por 1 minuto)'})).toHaveAttribute('href',/token=temporary/);
});

test('Pix manual envia comprovante privado e mantém pedido pendente', async ({page}) => {
  await mock(page);
  let uploaded = false;
  await page.route('**/rest/v1/package_requests*', route => route.fulfill({json:[{id:'request-pix',student_id:'student1',package_id:'package1',package_name:'Pacote Carro',price_cents:26910,status:'pending',payment_method:'cash',pricing_demo:false,pix_payment:{code:'PIX-TESTE-SEM-VALIDADE',receiver:'Recebedor de teste',bank:'Banco de teste'}}]}));
  await page.route('**/storage/v1/object/package-receipts/**', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().url()).toMatch(/request-pix\/[0-9a-f-]+\.pdf$/);
    uploaded = true;
    return route.fulfill({json:{Key:'receipt'}});
  });
  await page.route('**/storage/v1/object/list/package-receipts', route => route.fulfill({json:uploaded ? [{name:'00000000-0000-4000-8000-000000000001.pdf'}] : []}));
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Pagamentos',exact:true}).click();
  await page.getByRole('button',{name:'Ver Pix e enviar comprovante'}).click();
  await expect(page.getByLabel('Código ou chave Pix')).toHaveValue('PIX-TESTE-SEM-VALIDADE');
  const input = page.getByLabel('Anexar comprovante Pix',{exact:false});
  await input.setInputFiles({name:'teste.txt',mimeType:'text/plain',buffer:Buffer.from('teste')});
  await page.getByRole('button',{name:'Enviar comprovante para análise'}).click();
  await expect(page.getByText('Escolha uma imagem JPG, PNG ou PDF de até 5 MB.')).toBeVisible();
  expect(uploaded).toBe(false);
  await input.setInputFiles({name:'teste.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 teste')});
  await page.getByRole('button',{name:'Enviar comprovante para análise'}).click();
  await expect(page.getByText('Comprovante enviado.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Atualizar comprovantes'}).click();
  await expect(page.getByRole('button',{name:'Preparar comprovante 1'})).toBeVisible();
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true}).click();
  await expect(page.getByText('Você pode consultar horários, mas precisa de créditos',{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('primeiro acesso orienta escolha e acompanha interesse sem duplicar', async ({page}) => {
  await mock(page);
  let requested = false, submissions = 0;
  await page.route('**/rest/v1/package_requests*', route => route.fulfill({json:requested ? [{id:'request-new',student_id:'student1',package_id:'package1',package_name:'Pacote Carro',price_cents:35880,status:'pending',payment_method:'card',installment_count:3,review_started_at:'2026-10-18T12:00:00Z'}] : []}));
  await page.route('**/rest/v1/rpc/quote_package', route => route.fulfill({json:[{original_cents:35880,discount_cents:0,total_cents:35880,installment_count:12,pricing_demo:true}]}));
  await page.route('**/rest/v1/rpc/request_manual_package', route => {requested=true;submissions++;return route.fulfill({json:'request-new'});});
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('button',{name:'Escolher meu pacote',exact:true}).click();
  await page.getByRole('button',{name:'Moto — Categoria A',exact:true}).click();
  await expect(page.getByText('Não há um pacote disponível nesta opção',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Carro — Categoria B',exact:true}).click();
  await page.getByRole('button',{name:'Escolher este pacote'}).click();
  await page.getByLabel('Quantidade de parcelas').selectOption('3');
  await page.getByRole('button',{name:'Conferir valor',exact:true}).click();
  await page.getByRole('button',{name:'Continuar para pagamento'}).click();
  await expect(page.getByRole('dialog',{name:'Pagamento no cartão'})).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Cartão de crédito · 3 parcelas.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Comprar aulas',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Recebemos seu interesse',exact:true})).toBeVisible();
  await expect(page.getByText('Não é necessário solicitar este pacote novamente.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Continuar para pagamento'})).toHaveCount(0);
  expect(submissions).toBe(1);
  await page.getByRole('button',{name:'Quero conhecer outros pacotes'}).click();
  await page.getByRole('button',{name:'Carro — Categoria B',exact:true}).click();
  await expect(page.getByText('Você já tem uma solicitação pendente deste pacote.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('aulas liberadas destacam primeiro agendamento',async({page})=>{
  await mock(page);
  await page.route('**/rest/v1/credit_grants*',route=>route.fulfill({json:[{student_id:'student1',lessons_a:0,lessons_b:2}]}));
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('button',{name:'Agendar nova aula'}).click();
  await expect(page.getByRole('heading',{name:'Escolha um horário livre'})).toBeVisible();
});
const uid = "00000000-0000-4000-8000-000000000001";
const user = { id: uid, aud: "authenticated", role: "authenticated", email: "aluno@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const jwt = () => [Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"), Buffer.from(JSON.stringify({ sub: uid, aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url"), "testsignature"].join(".");
test('checkout de teste usa pedido e explica função indisponível',async({page})=>{
  await mock(page,false,true);
  await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:[{id:'00000000-0000-4000-8000-000000000010',student_id:'student1',package_id:'package1',package_name:'Pacote Carro',price_cents:26910,status:'pending',pricing_demo:true,payment_method:'cash',installment_count:1}]}));
  let sent;
  await page.route('**/functions/v1/mercado-pago-test-checkout',r=>{sent=r.request().postDataJSON();return r.fulfill({status:503,json:{error:'O checkout de teste ainda não foi ativado no servidor.'}});});
  await page.goto('/aluno?checkout=teste');
  await page.getByLabel('E-mail',{exact:true}).fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
  const region=page.getByRole('region',{name:'Teste de pagamento do administrador'});
  await expect(region).toContainText('Total do pedido: R$ 269,10');
  await expect(page.getByText(/Este retorno não confirma pagamento nem libera créditos/)).toBeVisible();
  await region.getByRole('button',{name:'Testar pagamento do pacote'}).click();
  await expect(region).toContainText('O checkout de teste ainda não foi ativado no servidor.');
  expect(sent).toEqual({request_id:'00000000-0000-4000-8000-000000000010'});
  await expect(region.getByRole('button',{name:'Testar pagamento do pacote'})).toBeEnabled();
});
test('aluno comum não vê checkout administrativo de teste',async({page})=>{
  const calls=await mock(page);
  await page.goto('/aluno');await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('button',{name:'Meus pacotes',exact:true}).click();
  await expect.poll(()=>calls.some(c=>c.path.endsWith('/my_access_role'))).toBe(true);
  await expect(page.getByRole('region',{name:'Teste de pagamento do administrador'})).toHaveCount(0);
});

test('confirmação verificada aparece após atualizar sem criar cobrança ou liberar créditos',async({page})=>{
  const calls=await mock(page,false,true);
  let confirmedStatus='in_process';
  await page.route('**/rest/v1/mp_test_payments*',route=>{
    expect(route.request().method()).toBe('GET');
    return route.fulfill({json:[{payment_id:'456',request_id:'request1',amount_cents:29900,
      status:confirmedStatus,confirmed_at:'2026-10-11T12:00:00Z'}]});
  });
  await page.goto('/aluno?checkout=teste&status=approved');
  await page.getByLabel('E-mail',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  const region=page.getByRole('region',{name:'Teste de pagamento do administrador'});
  await expect(region.getByText('Em análise',{exact:true})).toBeVisible();
  await expect(region.getByText('Aprovado no teste',{exact:true})).toHaveCount(0);
  confirmedStatus='approved';
  await region.getByRole('button',{name:'Atualizar pagamentos'}).click();
  await expect(region.getByText('Aprovado no teste',{exact:true})).toBeVisible();
  expect(calls.some(c=>/resolve_package|record_mp_test_payment|mercado-pago-test-checkout/.test(c.path))).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test('erro ao consultar confirmações permite tentar novamente',async({page})=>{
  await mock(page,false,true);
  let offline=true;
  await page.route('**/rest/v1/mp_test_payments*',route=>{
    return offline?route.fulfill({status:503,json:{message:'offline'}}):route.fulfill({json:[]});
  });
  await page.goto('/aluno?checkout=teste');
  await page.getByLabel('E-mail',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  const region=page.getByRole('region',{name:'Teste de pagamento do administrador'});
  await expect(region.getByRole('status')).toContainText('Não foi possível consultar',{timeout:15000});
  offline=false;
  await region.getByRole('button',{name:'Atualizar pagamentos'}).click();
  await expect(region.getByRole('status')).toContainText('Nenhuma confirmação recebida');
});
test('prévia de depósito revisa sem gerar cobrança',async({page})=>{
  const calls=await mock(page);
  await page.goto('/aluno');await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page.getByRole('region',{name:'Carteira do aluno'})).toContainText('Demonstração');
  const before=calls.filter(c=>c.path.includes('/rpc/')).length;
  await page.getByRole('button',{name:'Adicionar saldo',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'Adicionar saldo'});
  await modal.getByLabel('Valor do depósito (R$)').fill('150.50');
  await modal.getByLabel('Cartão',{exact:true}).check();
  await modal.getByRole('button',{name:'Revisar depósito'}).click();
  await expect(modal).toContainText('R$ 150,50');
  await expect(modal.getByRole('button',{name:'Pagamento em breve'})).toBeDisabled();
  await page.keyboard.press('Escape');await expect(modal).toHaveCount(0);
  expect(calls.filter(c=>c.path.includes('/rpc/')).length).toBe(before);
});
test('admin salva informações públicas e valida links',async({page})=>{
  await mock(page,false,true);let saved;
  await page.route('**/rest/v1/site_settings*',r=>{
    if(r.request().method()==='PATCH'){saved=r.request().postDataJSON();return r.fulfill({json:{id:true}});}
    return r.fulfill({json:{id:true,city:'Caçapava',whatsapp:'5512996225250',ai_enabled:true,commercial_info:{}}});
  });
  await page.goto('/admin');await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Configurações do site',exact:true}).click();
  await page.getByLabel('Duração padrão da aula (minutos)').fill('50');
  await page.getByLabel('Local e ponto de encontro').fill('Praça de teste');
  await page.getByLabel('Link do Instagram').fill('http://example.com');
  await page.getByRole('button',{name:'Salvar configurações do site'}).click();
  await expect(page.getByText('Use links HTTPS sem credenciais.')).toBeVisible();
  expect(saved).toBeUndefined();
  await page.getByLabel('Link do Instagram').fill('https://example.com');
  await page.getByLabel('Código Pix copia e cola ou chave Pix').fill('PIX-TESTE-SEM-VALIDADE');
  await page.getByLabel('Nome do recebedor Pix').fill('Recebedor de teste');
  await page.getByLabel('Banco do recebedor Pix').fill('Banco de teste');
  await page.getByRole('button',{name:'Salvar configurações do site'}).click();
  await expect(page.getByText('Configurações salvas. Reabra ou atualize a página pública para conferir.')).toBeVisible();
  expect(saved.commercial_info.lessonMinutes).toBe(50);expect(saved.commercial_info.lessonLocation).toBe('Praça de teste');
  expect(saved.commercial_info.pixCode).toBe('PIX-TESTE-SEM-VALIDADE');
  expect(saved.commercial_info.pixReceiver).toBe('Recebedor de teste');
  expect(saved.commercial_info.pixBank).toBe('Banco de teste');
});
test('resumo consulta vagas e abre listas com filtros corretos',async({page})=>{
  await mock(page,false,true);
  let failed=true;
  await page.route('**/rest/v1/rpc/available_slots',r=>r.fulfill(failed?{status:500,json:{message:'Falha'}}:{json:[{id:'slot'}]}));
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  const summary=page.getByRole('region',{name:'Resumo do administrador'});
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Não foi possível consultar as vagas.');
  failed=false;
  await summary.getByRole('button',{name:'Tentar novamente',exact:true}).click();
  await expect(summary).toContainText('Moto: 1 · Carro: 1');
  await summary.getByRole('button',{name:/Pedidos pendentes/}).click();
  await expect(page.getByLabel('Resultado do pedido')).toHaveValue('pending');
  await page.getByRole('button',{name:'Resumo',exact:true}).click();
  await summary.getByRole('button',{name:/Alunos ativos/}).click();
  await expect(page.getByLabel('Situação do cadastro')).toHaveValue('active');
});
test('ficha reconcilia créditos e aulas sem misturar outros alunos',async({page})=>{
  await mock(page,false,true);
  await page.route('**/rest/v1/credit_grants*',r=>r.fulfill({json:[{id:'g1',student_id:'student1',request_id:'request1',lessons_a:2,lessons_b:5,reason:'Liberação manual'},{id:'g2',student_id:'other',lessons_a:100,lessons_b:100}]}));
  await page.route('**/rest/v1/lessons*',r=>r.fulfill({json:['scheduled','completed','missed','cancelled'].map((status,i)=>({id:String(i),student_id:'student1',category:'B',status,starts_at:'2026-10-10T12:00:00Z',ends_at:'2026-10-10T12:50:00Z',instructor_id:'instructor1',vehicle_id:'vehicle1'}))}));
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Alunos',exact:true}).click();
  await page.getByLabel('Buscar aluno').fill('Teste');
  await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Ficha do aluno'});
  await expect(dialog.getByRole('region',{name:'Saldo B'})).toContainText('Recebidos: 5 · Reservados: 1 · Utilizados: 2');
  await dialog.getByRole('button',{name:'Extrato',exact:true}).click();
  await expect(dialog).toContainText('Saldo atual: moto 2 · carro 2');
  await expect(dialog).toContainText('0 · cancelada, sem desconto');
  await expect(dialog).not.toContainText('+100');
  await dialog.getByRole('button',{name:'Pedidos',exact:true}).click();
  await expect(dialog).toContainText('Pacote Carro');
  await dialog.getByRole('button',{name:'Aulas',exact:true}).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  await expect(dialog.getByRole('listitem')).toContainText('Agendada');
  await dialog.getByLabel('Status das aulas').selectOption('cancelled');
  await expect(dialog.getByRole('listitem')).toContainText('Cancelada');
  await dialog.getByLabel('Status das aulas').selectOption('');
  await expect(dialog.getByRole('listitem')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Ver ficha',exact:true})).toBeFocused();
  await expect(page.getByLabel('Buscar aluno')).toHaveValue('Teste');
  await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
  await dialog.getByRole('button',{name:'Editar aluno',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Nome',{exact:true})).toHaveValue('Aluno Teste');
});
test('filtros do kanban e limite de finalizados',async({page})=>{
  await mock(page,false,true);
  const rows=Array.from({length:14},(_,i)=>({id:String(i),student_id:'student1',package_name:`Pacote ${i}`,price_cents:29900,lessons_a:i===0?2:0,lessons_b:i===0?0:2,status:i===0?'rejected':'approved',created_at:'2026-10-06T01:00:00Z'}));
  await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:rows}));
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Pedidos (0)',exact:true}).click();
  const finished=page.getByRole('region',{name:'Pedido finalizado'});
  await expect(finished.getByRole('article')).toHaveCount(12);
  await page.getByRole('button',{name:'Mostrar mais finalizados (2)'}).click();
  await expect(finished.getByRole('article')).toHaveCount(14);
  await page.getByLabel('Resultado do pedido').selectOption('rejected');
  await expect(finished.getByRole('article')).toHaveCount(1);
  await page.getByLabel('Categoria do pedido').selectOption('B');
  await expect(finished.getByRole('article')).toHaveCount(0);
  await page.getByRole('button',{name:'Limpar filtros de pedidos'}).click();
  await page.getByLabel('Buscar pedido').fill('pacote 0');
  await expect(finished.getByRole('article')).toHaveCount(1);
  await page.getByLabel('Solicitado desde').fill('2026-10-06');
  await expect(finished.getByRole('article')).toHaveCount(0);
  await page.getByLabel('Solicitado desde').fill('2026-10-05');
  await page.getByLabel('Solicitado até').fill('2026-10-05');
  await expect(finished.getByRole('article')).toHaveCount(1);
  await page.getByRole('button',{name:'Atualizar',exact:true}).click();
  await expect(page.getByLabel('Buscar pedido')).toHaveValue('pacote 0');
  await expect(finished.getByRole('article')).toHaveCount(1);
});
for (const state of ['new','pending','credit']) {
  test(`próximo passo do aluno: ${state}`,async({page})=>{
    await mock(page);
    await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:state==='pending'?[{id:'r',student_id:'student1',status:'pending',package_name:'Carro',price_cents:29900}]:[]}));
    await page.route('**/rest/v1/credit_grants*',r=>r.fulfill({json:state==='credit'?[{id:'c',student_id:'student1',lessons_a:0,lessons_b:2}]:[]}));
    await page.goto('/aluno');
    await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
    await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
    await page.getByRole('button',{name:'Entrar',exact:true}).click();
    const next=page.getByRole('heading',{name:'Seu próximo passo'}).locator('..');
    await next.getByRole('button',{name:state==='credit'?'Agendar aula':state==='pending'?'Acompanhar pedido':'Escolher pacote',exact:true}).click();
    await expect(page.getByRole('button',{name:state==='credit'?'Agendar aula':'Meus pacotes',exact:true})).toHaveAttribute('aria-current','page');
  });
}
test('kanban move pedido para análise e finaliza aprovado ou recusado', async ({ page }) => {
  await mock(page, false, true);
  let rows = ['one','two'].map(id=>({id,student_id:'student1',package_name:`Pacote ${id}`,price_cents:29900,lessons_a:0,lessons_b:2,status:'pending'}));
  await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:rows}));
  await page.route('**/rest/v1/rpc/confirm_manual_package_payment',r=>{
    const p=r.request().postDataJSON();rows=rows.map(v=>v.id===p.p_request?{...v,status:'approved',reason:p.p_reason,payment_confirmed_at:new Date().toISOString()}:v);
    return r.fulfill({json:null});
  });
  await page.route('**/rest/v1/rpc/start_package_review',r=>{
    rows=rows.map(v=>v.id===r.request().postDataJSON().p_request?{...v,review_started_at:new Date().toISOString()}:v);
    return r.fulfill({json:null});
  });
  await page.route('**/rest/v1/rpc/resolve_package',r=>{
    const p=r.request().postDataJSON();rows=rows.map(v=>v.id===p.p_request?{...v,status:p.p_approve?'approved':'rejected',reason:p.p_reason}:v);
    return r.fulfill({json:null});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Pedidos (2)',exact:true}).click();
  for (const approved of [true,false]) {
    await page.getByRole('region',{name:'Solicitado',exact:true}).getByRole('button',{name:'Iniciar análise'}).first().click();
    const review=page.getByRole('region',{name:'Em análise',exact:true});
    await expect(review.getByRole('article')).toHaveCount(1);
    await review.getByLabel('Motivo da decisão').fill('Conferido pela equipe');
    if(approved) await review.getByRole('checkbox',{name:/Conferi o recebimento/}).check();
    await review.getByRole('button',{name:approved?'Confirmar pagamento e liberar aulas':'Recusar',exact:true}).click();
    await expect(page.getByRole('region',{name:'Pedido finalizado'}).getByText(approved?'Finalizado · Aprovado':'Finalizado · Recusado',{exact:true})).toBeVisible();
  }
});

test('pedidos do aluno ficam recolhidos e separados das ofertas', async ({page})=>{
  await mock(page);
  await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:[{id:'r1',student_id:'student1',package_name:'Pedido em andamento',price_cents:29900,status:'pending',review_started_at:new Date().toISOString()}]}));
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('button',{name:'Meus pacotes',exact:true}).click();
  await expect(page.getByText('Pedido em andamento',{exact:true})).not.toBeVisible();
  await page.getByText('Meus pedidos (1) · acompanhar',{exact:true}).click();
  await expect(page.getByText('Pedido em andamento',{exact:true})).toBeVisible();
  await expect(page.getByText('Em análise',{exact:true})).toBeVisible();
});
test('edição individual trata conflito e salva sem criar outra aula', async ({ page }) => {
  await mock(page, false, true);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  let lesson = { id:'lesson1',student_id:'student1',instructor_id:'instructor1',vehicle_id:'vehicle1',category:'B',status:'scheduled',starts_at:day+'T08:00:00-03:00',ends_at:day+'T08:50:00-03:00' };
  let attempts = 0;
  await page.route('**/rest/v1/lessons*', route => route.fulfill({json:[lesson]}));
  await page.route('**/rest/v1/rpc/reschedule_options', route => route.fulfill({json:[{id:'slot2',instructor_id:'instructor1',vehicle_id:'vehicle1',starts_at:day+'T14:00:00-03:00',ends_at:day+'T14:50:00-03:00'}]}));
  await page.route('**/rest/v1/rpc/reschedule_lesson', route => {
    expect(route.request().postDataJSON()).toEqual({p_lesson:'lesson1',p_slot:'slot2'});
    attempts++;
    if(attempts===1)return route.fulfill({status:400,json:{code:'P0001',message:'Horário indisponível. A aula original foi mantida.'}});
    lesson={...lesson,starts_at:day+'T14:00:00-03:00',ends_at:day+'T14:50:00-03:00'};
    return route.fulfill({json:null});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo', {exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha', {exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Agenda',exact:true}).click();
  await page.getByRole('button',{name:'Ver',exact:true}).click();
  await expect(page.getByRole('button',{name:'Excluir',exact:true})).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('Aluno Teste');
  await expect(page.getByRole('dialog').getByRole('button',{name:'Cancelar aula',exact:true})).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{name:'Editar agendamento',exact:true}).click();
  await expect(page.getByRole('dialog').getByLabel('Novo horário e instrutor')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Editar agendamento',exact:true}).click();
  await page.getByLabel('Novo horário e instrutor').selectOption('slot2');
  await page.getByRole('button',{name:'Salvar alteração',exact:true}).click();
  await expect(page.getByText('Horário indisponível. A aula original foi mantida.',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'08:00 · Aluno Teste'})).toBeVisible();
  await page.getByLabel('Novo horário e instrutor').selectOption('slot2');
  await page.getByRole('button',{name:'Salvar alteração',exact:true}).click();
  await expect(page.getByRole('heading',{name:'14:00 · Aluno Teste'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Cancelar aula',exact:true})).toHaveCount(1);
  expect(attempts).toBe(2);
});
async function mock(page, broken = false, admin = false, keepWelcome = false) {
  if (!keepWelcome) await page.addLocatorHandler(page.getByRole('dialog',{name:'Boas-vindas à Habilita+',exact:true}),async dialog=>{await dialog.getByRole('button',{name:'Fechar e continuar',exact:true}).click();});
  const calls = [];
  let rules = [], exceptions = [];
  let studentName='Aluno Teste';
  let packages=[{id:'package1',slug:'carro',name:'Pacote Carro',category:'B',lessons_a:0,lessons_b:2,price_cents:29900,card_total_cents:35880,pricing_demo:true,exam_vehicle:true,free_retest:true,retest_terms:'',card_installments:12,boleto_installments:6,active:true}];
  let bookingSettings={id:true,minimum_notice_hours:2,cancellation_notice_hours:24,daily_limit:2};
  await page.route("https://test.supabase.co/**", async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    calls.push({ path, body: req.postDataJSON() });
    let body = {}, status = 200;
    if (path.endsWith("/token")) {
      if (req.postDataJSON().password === "errada") { status = 400; body = { code: "invalid_credentials", error_code: "invalid_credentials", msg: "Invalid login credentials" }; }
      else body = { access_token: jwt(), refresh_token: "refresh-test", token_type: "bearer", expires_in: 3600, user };
    } else if (path.endsWith("/signup")) body = user;
    else if (path.endsWith("/user")) body = user;
    else if (path.includes("/rest/v1/")) {
      if(path.endsWith('/booking_settings')){if(req.method()==='PATCH')bookingSettings={...bookingSettings,...req.postDataJSON()};body=bookingSettings;}
      else if(path.endsWith('/packages')){if(req.method()==='PATCH')packages=[{...packages[0],...req.postDataJSON()}];body=packages;}
      else if(path.endsWith('/students')&&req.method()==='PATCH'){studentName=req.postDataJSON().name;body=null;}
      else if (path.endsWith('/schedule_rules')) {
        if (req.method() === 'POST') rules = [{...req.postDataJSON(),id:'rule1'}];
        body = rules;
      }
      else if (path.endsWith('/schedule_exceptions')) {
        if (req.method() === 'POST') exceptions = [req.postDataJSON()];
        body = exceptions;
      }
      else if (path.endsWith('/rpc/my_access_role')) body = admin ? 'admin' : 'student';
      else if (path.endsWith('/rpc/resolve_package') || path.endsWith('/rpc/publish_slot')) body = null;
      else if (broken) { status = 403; body = { message: "Access unavailable" }; }
      else if (admin && path.endsWith('/students') && !new URL(req.url()).searchParams.has('user_id')) body = [{id:'student1',name:studentName,category:'B',active:true,phone:'11999999999'}];
      else if (admin && path.endsWith('/instructors')) body = [{id:'instructor1',name:'Emerson',category:'A+B',active:true}];
      else if (admin && path.endsWith('/vehicles')) body = [{id:'vehicle1',name:'Fiat Mobi',category:'B',active:true}];
      else if (admin && path.endsWith('/package_requests')) body = [{id:'request1',student_id:'student1',package_name:'Pacote Carro',price_cents:29900,lessons_a:0,lessons_b:2,status:'pending'}];
      else if (path.endsWith("/students")) body = { id: "student1", name: "Aluno Teste", phone: "11999999999", active: true, category: "B", licensed_driver: true };
      else if (path.endsWith("/site_settings")) body = { whatsapp: "5512996225250", ai_enabled: false };
      else if (path.endsWith("/packages")) body = [{ id: "package1", name: "Pacote Carro", category: "B", lessons_a: 0, lessons_b: 2, price_cents: 29900 }];
      else body = [];
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return calls;
}

test('cupom inválido, troca de forma e revalidação antes de solicitar',async({page})=>{
  await mock(page);let failSubmit=true;const sent=[];
  await page.route('**/rest/v1/rpc/quote_package',route=>{
    const p=route.request().postDataJSON();
    if(p.p_coupon==='ERRADO')return route.fulfill({status:400,json:{code:'P0001',message:'Cupom inválido, expirado ou não aplicável a este pacote'}});
    const original=p.p_method==='cash'?29900:35880,discount=p.p_coupon?Math.round(original*.1):0;
    return route.fulfill({json:[{original_cents:original,discount_cents:discount,total_cents:original-discount,installment_count:p.p_method==='cash'?1:12,coupon_code:p.p_coupon||null,pricing_demo:true}]});
  });
  await page.route('**/rest/v1/rpc/request_manual_package',route=>{
    sent.push(route.request().postDataJSON());
    if(failSubmit){failSubmit=false;return route.fulfill({status:400,json:{code:'P0001',message:'Cupom inválido, expirado ou não aplicável a este pacote'}});}
    return route.fulfill({json:'request2'});
  });
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Comprar aulas',exact:true}).click();
  await page.getByRole('button',{name:'Carro — Categoria B',exact:true}).click();
  await page.getByRole('button',{name:'Escolher este pacote',exact:true}).click();
  await expect(page.getByText('Valores fictícios para visualização')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Continuar para pagamento',exact:true})).toBeDisabled();
  await page.getByLabel('Cupom de desconto (opcional)').fill('ERRADO');
  await page.getByRole('button',{name:'Aplicar cupom',exact:true}).click();
  await expect(page.getByText('Cupom inválido, expirado ou não aplicável a este pacote')).toBeVisible();
  await page.getByLabel('Cupom de desconto (opcional)').fill('habilita10');
  await page.getByRole('button',{name:'Aplicar cupom',exact:true}).click();
  await expect(page.getByText('Total: R$ 322,92')).toBeVisible();
  await page.getByLabel('Forma de pagamento').selectOption('cash');
  await expect(page.getByRole('button',{name:'Continuar para pagamento',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Aplicar cupom',exact:true}).click();
  await expect(page.getByText('Total: R$ 269,10')).toBeVisible();
  await page.getByRole('button',{name:'Continuar para pagamento',exact:true}).click();
  await expect(page.getByText('Cupom inválido, expirado ou não aplicável a este pacote')).toBeVisible();
  await expect(page.getByRole('button',{name:'Continuar para pagamento',exact:true})).toBeDisabled();
  await page.getByLabel('Cupom de desconto (opcional)').fill('');
  await page.getByRole('button',{name:'Conferir valor',exact:true}).click();
  await page.getByRole('button',{name:'Continuar para pagamento',exact:true}).click();
  await expect(page.getByText('Recebemos seu interesse. Acompanhe os próximos passos abaixo.')).toBeVisible();
  expect(sent[0]).toEqual({p_package:'package1',p_coupon:'HABILITA10',p_method:'cash',p_expected_total:26910,p_expected_installments:1,p_installments:1});
  expect(sent[1].p_coupon).toBe('');expect(sent[1].p_expected_total).toBe(29900);
});

test('administrador altera preços e cadastra cupom fixo',async({page})=>{
  const calls=await mock(page,false,true);let coupons=[];
  await page.route('**/rest/v1/coupons*',route=>{
    if(route.request().method()==='POST')coupons=[{...route.request().postDataJSON(),id:'coupon1'}];
    return route.fulfill({json:coupons});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Catálogo',exact:true}).click();
  await page.getByRole('button',{name:'Editar',exact:true}).click();
  await page.getByLabel('Preço à vista (R$)').fill('300');
  await expect(page.getByLabel('Valor total parcelado (R$)')).toHaveValue('360');
  await page.getByLabel('Preço à vista (R$)').fill('');
  await page.getByLabel('Preço à vista (R$)').fill('500');
  await expect(page.getByLabel('Valor total parcelado (R$)')).toHaveValue('600');
  await page.getByLabel('Preço à vista (R$)').fill('300');
  await page.getByLabel('Valor total parcelado (R$)').fill('399.60');
  await page.getByLabel('Número de parcelas').fill('6');
  await page.getByRole('button',{name:'Salvar no site'}).click();
  await expect(page.getByText('Catálogo atualizado no banco.')).toBeVisible();
  const saved=calls.find(c=>c.path.endsWith('/packages')&&c.body?.card_total_cents===39960);
  expect(saved.body.price_cents).toBe(30000);expect(saved.body.card_installments).toBe(6);
  await page.getByLabel('Código do cupom').fill('TESTE50');
  await page.getByLabel('Tipo de desconto').selectOption('fixed');
  await page.getByLabel('Desconto (R$)').fill('50');
  await page.getByRole('button',{name:'Salvar cupom',exact:true}).click();
  await expect(page.getByRole('heading',{name:'TESTE50',exact:true})).toBeVisible();
  expect(coupons[0].amount).toBe(5000);expect(coupons[0].demo_only).toBe(true);
});

test('aluno vê próximas aulas compactas e histórico separado', async ({page}) => {
  await mock(page);
  const future = new Date(Date.now()+7*86400000).toISOString();
  await page.route('**/rest/v1/lessons*', route => route.fulfill({json:[
    {id:'future',student_id:'student1',category:'A',status:'scheduled',starts_at:future,ends_at:future},
    {id:'past',student_id:'student1',category:'B',status:'cancelled',starts_at:'2026-01-01T12:00:00Z'}
  ]}));
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('button',{name:'Minhas aulas',exact:true}).click();
  const list = page.getByRole('region',{name:'Lista de aulas'});
  await expect(list.getByText('Aula de moto',{exact:true})).toBeVisible();
  await expect(list.getByText('Aula de carro',{exact:true})).toHaveCount(0);
  await list.getByRole('button',{name:'Histórico (1)',exact:true}).click();
  await expect(list.getByText('Aula de carro',{exact:true})).toBeVisible();
  await expect(list.getByRole('button',{name:'Cancelar aula',exact:true})).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
test("cadastro envia senha ao Auth e aguarda confirmação, sem login fictício", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/cadastro");
  await page.getByLabel("Nome completo").fill("Novo Aluno");
  await page.getByLabel("WhatsApp com DDD").fill("11999999999");
  await page.getByLabel("E-mail", { exact: true }).fill("aluno@example.com");
  await page.getByLabel("Senha", { exact: true }).fill("senha-teste-123");
  await page.getByLabel("Confirme a senha").fill("senha-teste-123");
  await page.getByRole("button", { name: "Criar conta grátis" }).click();
  await expect(page.getByRole("status")).toContainText("Confira seu e-mail");
  const sent = calls.find(c => c.path.endsWith("/signup"));
  expect(sent.body.data).toEqual({ name: "Novo Aluno", phone: "11999999999", category: "B" });
  expect(await page.evaluate(() => localStorage.getItem("habilita-plus-v1"))).toBeNull();
  await expect(page.getByRole("navigation", { name: "Área do aluno" })).toHaveCount(0);
});
for(const [path,query] of [['admin','recuperar=1'],['instrutor','primeiro-acesso=1'],['aluno','recuperar=1']]){
  test('recuperar acesso '+path,async({page})=>{
    const calls=await mock(page,false,path==='admin');
    await page.goto('/'+path);
    await page.locator('input[type=email]').first().fill(user.email);
    const request=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('/recover'));
    await page.getByText('Esqueci minha senha',{exact:true}).click();
    if(path!=='aluno')await page.getByText('Enviar link de recuperação',{exact:true}).click();
    const url=new URL((await request).url()).searchParams.get('redirect_to');
    expect(url).toBe(new URL('/'+path+'?'+query,page.url()).href);
    await expect(page.getByText(/Se o e-mail estiver cadastrado|Se houver uma conta/)).toBeVisible();
    if(path==='instrutor')await page.route('**/rpc/instructor_portal',r=>r.fulfill({json:{instructor:{name:'Teste'},lessons:[]}}));
    await page.goto(url+'#access_token='+jwt()+'&refresh_token=refresh-test&expires_in=3600&token_type=bearer&type=recovery');
    const fields=page.locator('input[type=password]');
    await expect(fields).toHaveCount(2);
    await fields.first().fill('senha-nova-teste');
    await fields.last().fill('senha-nova-teste');
    await fields.last().press('Enter');
    await expect.poll(()=>calls.some(c=>c.path.endsWith('/user')&&c.body?.password==='senha-nova-teste')).toBeTruthy();
  });
}
test("login, recuperação, consulta de vagas sem crédito e saída", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/aluno");
  await page.getByLabel("E-mail", { exact: true }).fill("aluno@example.com");
  await page.getByRole("button", { name: "Esqueci minha senha" }).click();
  await expect(page.getByRole("status")).toContainText("Se houver uma conta");
  expect(calls.some(c => c.path.endsWith("/recover"))).toBeTruthy();
  await page.getByLabel("Senha", { exact: true }).fill("errada");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("E-mail ou senha incorretos");
  await page.getByLabel("Senha", { exact: true }).fill("senha-teste-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Olá, Aluno" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Agendar aula", exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Vamos começar suas aulas?'})).toBeVisible();
  expect(calls.some(c => c.path.endsWith("/book_lesson"))).toBeFalsy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Olá, Aluno" })).toHaveCount(0);
});
test("falha do banco não usa dados locais e admin não abre demonstração", async ({ page }) => {
  await mock(page, true);
  await page.goto("/aluno");
  await page.getByLabel("E-mail", { exact: true }).fill("aluno@example.com");
  await page.getByLabel("Senha", { exact: true }).fill("senha-teste-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText("Não conseguimos carregar sua conta.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Agendar aula", exact: true })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Acesso restrito" })).toBeVisible();
});

test('consulta de horários travada não bloqueia a configuração semanal', async ({page}) => {
  await mock(page,false,true);
  await page.route('**/rest/v1/rpc/available_slots', () => {});
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Seu dia na Habilita+'})).toBeVisible();
  await page.getByRole('button',{name:'Configurar agenda',exact:true}).click();
  await expect(page.getByRole('button',{name:'Salvar e ativar rotina'})).toBeVisible();
});

test('calendário semanal, edição de aluno, catálogo público e regras persistidas',async({page})=>{
 const calls=await mock(page,false,true);
 await page.goto('/admin');
 await page.getByLabel('E-mail administrativo').fill('admin@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Agenda',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Visão semanal'})).toBeVisible();
 await page.getByRole('button',{name:'Alunos',exact:true}).click();
 await page.getByRole('button',{name:'Editar aluno',exact:true}).click();
 await page.getByLabel('Nome',{exact:true}).fill('Aluno Atualizado');
 await page.getByRole('button',{name:'Salvar aluno'}).click();
 await expect(page.getByRole('heading',{name:'Aluno Atualizado'})).toBeVisible();
 expect(calls.find(c=>c.path.endsWith('/students')&&c.body?.name==='Aluno Atualizado').body).not.toHaveProperty('credits');
 await page.getByRole('button',{name:'Ver ficha'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Aulas',exact:true}).click();
 await expect(page.getByText('Nenhuma aula registrada.')).toBeVisible();
 await page.getByRole('button',{name:'Fechar ficha'}).click();
 await page.getByRole('button',{name:'Regras',exact:true}).click();
 await page.getByLabel('Máximo de aulas por aluno/dia').fill('3');
 await page.getByRole('button',{name:'Salvar regras'}).click();
 await expect(page.getByText('Regras salvas.',{exact:false})).toBeVisible();
 expect(calls.find(c=>c.path.endsWith('/booking_settings')&&c.body).body.daily_limit).toBe(3);
 await page.getByRole('button',{name:'Catálogo',exact:true}).click();
 await page.getByRole('button',{name:'Editar',exact:true}).click();
 await page.getByLabel('Nome',{exact:true}).fill('Pacote atualizado no banco');
 await page.getByRole('button',{name:'Salvar no site'}).click();
 await expect(page.getByText('Catálogo atualizado no banco.')).toBeVisible();
 await page.goto('/');
 await expect(page.locator('#pacotes').getByText('Pacote atualizado no banco',{exact:true})).toBeVisible();
});

test('administrador consulta alunos, decide pedidos e publica horário pelo servidor', async ({page}) => {
  const calls=await mock(page,false,true);
  await page.goto('/admin');
  await expect(page.getByRole('link',{name:'Área do aluno'})).toHaveCount(0);
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.getByRole('button',{name:'Alunos',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Aluno Teste',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Pedidos (1)',exact:true}).click();
  await page.getByText('Decidir pedido',{exact:true}).click();
  await page.getByLabel('Motivo da decisão').fill('Liberação manual autorizada');
  await expect(page.getByRole('button',{name:'Confirmar pagamento e liberar aulas'})).toBeDisabled();
  await page.getByRole('checkbox',{name:/Conferi o recebimento/}).check();
  await page.getByRole('button',{name:'Confirmar pagamento e liberar aulas'}).click();
  await expect(page.getByRole('status').filter({hasText:'Pagamento confirmado'})).toBeVisible();
  expect(calls.find(c=>c.path.endsWith('/confirm_manual_package_payment')).body).toEqual({p_request:'request1',p_reason:'Liberação manual autorizada'});
  await page.getByRole('button',{name:'Horários avulsos',exact:true}).click();
  await page.getByLabel('Data (horário de Brasília)').fill('2027-02-15');
  await page.getByRole('combobox',{name:'Instrutor',exact:true}).selectOption('instructor1');
  await page.getByRole('combobox',{name:'Veículo',exact:true}).selectOption('vehicle1');
  await page.getByRole('button',{name:'Liberar horário',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Horário liberado');
  expect(calls.find(c=>c.path.endsWith('/publish_slot')).body.p_start).toBe('2027-02-15T08:00:00-03:00');
  await page.getByRole('button',{name:'Configurar agenda',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Configurações da agenda'})).toBeVisible();
  await page.getByRole('combobox',{name:'Instrutor',exact:true}).selectOption('instructor1');
  await page.getByRole('combobox',{name:'Veículo',exact:true}).selectOption('vehicle1');
  await page.getByRole('checkbox',{name:'Sábado',exact:true}).check();
  await page.getByRole('button',{name:'Salvar e ativar rotina'}).click();
  await expect(page.getByText('Rotina salva.',{exact:false})).toBeVisible();
  const routine=calls.find(c=>c.path.endsWith('/schedule_rules') && c.body);
  expect(routine.body.weekdays).toEqual([1,2,3,4,5,6]);
  expect(routine.body.horizon).toBe(30);
  expect(routine.body.lunch_start).toBe('12:00');
  await page.getByLabel('Data bloqueada',{exact:true}).fill('2027-02-16');
  await page.getByLabel('Motivo',{exact:true}).fill('Folga');
  await page.getByRole('button',{name:'Bloquear data',exact:true}).click();
  await expect(page.getByText('16/02/2027 · Folga')).toBeVisible();
  await page.getByRole('button',{name:'Agenda',exact:true}).click();
  await page.getByRole('button',{name:'Configurar agenda',exact:true}).click();
  await expect(page.getByText('próximos 30 dias',{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.getByRole('button',{name:'Sair da administração'}).click();
  await expect(page.getByRole('heading',{name:'Acesso administrativo'})).toBeVisible();
  await expect(page).toHaveURL(/\/admin$/);
});


test('lista de alunos filtra, arquiva e restaura sem excluir histórico', async ({ page }) => {
  await mock(page, false, true);
  let students = [
    {id:'student1',name:'João Silva',phone:'12999998888',category:'B',active:true},
    {id:'student2',name:'Maria Antiga',phone:'12988887777',category:'A',active:false},
  ];
  let changes = 0;
  await page.route('**/rest/v1/students*', async route => {
    const req=route.request();
    expect(req.method()).not.toBe('DELETE');
    if(req.method()==='PATCH') {
      const id=new URL(req.url()).searchParams.get('id').replace('eq.','');
      const patch=req.postDataJSON();expect(Object.keys(patch)).toEqual(['active']);
      students=students.map(s=>s.id===id?{...s,...patch}:s);changes++;
      return route.fulfill({json:{id}});
    }
    return route.fulfill({json:students});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo',{exact:true}).fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Alunos',exact:true}).click();
  const list=page.getByRole('region',{name:'Lista de alunos'});
  await expect(list.getByText('João Silva',{exact:true})).toBeVisible();
  await expect(list.getByText('Maria Antiga',{exact:true})).toHaveCount(0);
  await page.getByLabel('Buscar aluno').fill('joao');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('Categoria do aluno').selectOption('A');
  await expect(list.getByText('Nenhum aluno encontrado com estes filtros.')).toBeVisible();
  await page.getByLabel('Categoria do aluno').selectOption('');
  page.once('dialog',d=>d.dismiss());
  await list.getByRole('button',{name:'Enviar ao arquivo morto'}).click();
  expect(changes).toBe(0);
  page.once('dialog',d=>d.accept());
  await list.getByRole('button',{name:'Enviar ao arquivo morto'}).click();
  await expect(page.getByText('Cadastro enviado ao arquivo morto. Histórico e créditos preservados.')).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveCount(0);
  await page.getByLabel('Situação do cadastro').selectOption('archived');
  await page.getByLabel('Buscar aluno').fill('(12) 99999-8888');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  page.once('dialog',d=>d.accept());
  await list.getByRole('button',{name:'Restaurar cadastro'}).click();
  await expect(page.getByText('Cadastro restaurado.',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Buscar aluno')).toHaveValue('(12) 99999-8888');
  await expect(page.getByLabel('Situação do cadastro')).toHaveValue('archived');
  await expect(list.getByRole('listitem')).toHaveCount(0);
  await page.getByLabel('Situação do cadastro').selectOption('active');
  await expect(list.getByText('João Silva',{exact:true})).toBeVisible();
  expect(changes).toBe(2);
});

for (const [kind,menu] of [['students','Alunos'],['packages', 'Catálogo']]) {
  test(`active ${kind} can be removed from lists with history retained`, async ({page}) => {
    await mock(page,false,true);
    let row={id:'delete-active',name:'Active record',phone:'12999999999',category:'B',active:true,lessons_a:0,lessons_b:2,price_cents:30000};
    await page.route(`**/rest/v1/${kind}*`,route=>route.fulfill({json:[row]}));
    await page.route('**/rest/v1/rpc/admin_delete_registration',route=>{
      expect(route.request().postDataJSON()).toEqual({p_kind:kind,p_id:row.id});
      row={...row,active:false,deleted_at:new Date().toISOString()};
      return route.fulfill({json:null});
    });
    await page.goto('/admin');
    await page.getByLabel('E-mail administrativo').fill('admin@example.com');
    await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
    await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
    await page.getByRole('button',{name:menu,exact:true}).click();
    page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'Excluir cadastro',exact:true}).click();
    await expect(page.getByRole('button',{name:'Excluir cadastro',exact:true})).toHaveCount(0);
    expect(row.deleted_at).toBeTruthy();
  });
}
test('finished requests can be removed from board without deleting history', async ({page}) => {
  await mock(page,false,true);
  let rows=['approved','rejected','pending'].map((status,i)=>({id:`r${i}`,student_id:'student1',package_name:`Order ${i}`,price_cents:30000,lessons_a:0,lessons_b:2,status}));
  await page.route('**/rest/v1/package_requests*',route=>route.fulfill({json:rows}));
  await page.route('**/rest/v1/rpc/admin_archive_finished_request',route=>{
    const id=route.request().postDataJSON().p_request;
    rows=rows.map(r=>r.id===id?{...r,board_archived_at:new Date().toISOString()}:r);
    return route.fulfill({json:null});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Pedidos (1)',exact:true}).click();
  await expect(page.getByRole('button',{name:'Excluir do quadro',exact:true})).toHaveCount(2);
  for(let remaining=1;remaining>=0;remaining--) {
    page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'Excluir do quadro',exact:true}).first().click();
    await expect(page.getByRole('button',{name:'Excluir do quadro',exact:true})).toHaveCount(remaining);
  }
  expect(rows).toHaveLength(3);
  expect(rows.filter(r=>r.board_archived_at)).toHaveLength(2);
  expect(rows[2].status).toBe('pending');
});

test('signup opens onboarding immediately when email confirmation is disabled', async ({page}) => {
  await mock(page);
  await page.route('**/rest/v1/students*',r=>r.fulfill({json:{id:'student1',name:'Novo Aluno',active:true,category:'B',licensed_driver:false,onboarding_steps:{},journey_steps:{},ladv_documents:{}}}));
  await page.route('**/auth/v1/signup*', route => route.fulfill({json:{
    access_token:jwt(),refresh_token:'refresh-test',token_type:'bearer',expires_in:3600,user,
  }}));
  await page.goto('/cadastro');
  await page.getByLabel('Nome completo').fill('Novo Aluno');
  await page.getByLabel('WhatsApp com DDD').fill('11999999999');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByLabel('Confirme a senha').fill('senha-teste-123');
  await page.getByRole('button',{name:'Criar conta grátis'}).click();
  await expect(page.getByRole('heading',{name:'Minha jornada CNH',level:2})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Agendar aula',exact:true})).toBeDisabled();
  await expect(page.getByText('Confira seu e-mail',{exact:false})).toHaveCount(0);
});

test('new Pix request opens payment popup with saved receiver and remains in review', async ({page}) => {
  await mock(page); let request=null;
  await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:request?[request]:[]}));
  await page.route('**/rest/v1/rpc/quote_package',r=>r.fulfill({json:[{original_cents:29900,discount_cents:0,total_cents:29900,installment_count:1,pricing_demo:false}]}));
  await page.route('**/rest/v1/rpc/request_manual_package',r=>{
    expect(r.request().postDataJSON()).toEqual({p_package:'package1',p_coupon:'',p_method:'cash',p_expected_total:29900,p_expected_installments:1,p_installments:1});
    request={id:'pix-new',student_id:'student1',package_id:'package1',package_name:'Pacote Carro',price_cents:29900,payment_method:'cash',installment_count:1,status:'pending',review_started_at:'2026-10-18T12:00:00Z',pix_payment:{code:'PIX-TESTE',receiver:'Recebedor teste',bank:'Banco teste'}};
    return r.fulfill({json:request.id});
  });
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Comprar aulas',exact:true}).click();
  await page.getByRole('button',{name:'Carro — Categoria B',exact:true}).click();
  await page.getByRole('button',{name:'Escolher este pacote'}).click();
  await page.getByLabel('Forma de pagamento').selectOption('cash');
  await page.getByRole('button',{name:'Conferir valor'}).click();
  await page.getByRole('button',{name:'Continuar para pagamento'}).click();
  const popup=page.getByRole('dialog',{name:'Pagamento Pix'});
  await expect(popup).toBeVisible();
  await expect(popup.getByLabel('Código ou chave Pix')).toHaveValue('PIX-TESTE');
  await expect(popup).toContainText('Recebedor teste');
  await expect(popup).toContainText('Em análise');
  await expect(popup.getByLabel('Anexar comprovante Pix',{exact:false})).toBeVisible();
  expect(request.status).toBe('pending');
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
});

test('admin sees card installments in review and can open student WhatsApp', async ({page}) => {
  await mock(page,false,true);
  await page.route('**/rest/v1/package_requests*',r=>r.fulfill({json:[{id:'card-request',student_id:'student1',package_name:'Pacote Carro',price_cents:35880,lessons_b:2,lessons_a:0,payment_method:'card',installment_count:3,status:'pending',review_started_at:'2026-10-18T12:00:00Z'}]}));
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Pedidos (1)',exact:true}).click();
  const review=page.getByRole('region',{name:'Em análise',exact:true});
  await expect(review).toContainText('Cartão de crédito · 3x');
  await expect(review.getByRole('link',{name:'Abrir WhatsApp do aluno'})).toHaveAttribute('href',/wa\.me\/5511999999999/);
});

test('admin registers one standalone motorcycle lesson with entered prices', async ({page}) => {
  await mock(page,false,true); let saved;
  await page.route('**/rest/v1/packages*',r=>{
    if(r.request().method()==='POST'){saved=r.request().postDataJSON();return r.fulfill({json:null});}
    return r.fulfill({json:saved?[{...saved,id:'single'}]:[]});
  });
  await page.goto('/admin');
  await page.getByLabel('E-mail administrativo').fill('admin@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
  await page.getByRole('button',{name:'Catálogo',exact:true}).click();
  await page.getByRole('button',{name:'Cadastrar aula avulsa'}).click();
  await page.getByLabel('Tipo de experiência').selectOption('experiencia');
  await page.getByRole('combobox',{name:'Categoria',exact:true}).selectOption('A');
  await expect(page.getByLabel('Aulas de moto')).toHaveValue('1');
  await expect(page.getByLabel('Aulas de carro')).toHaveValue('0');
  await expect(page.getByLabel('Aulas de moto')).toBeDisabled();
  await page.getByLabel('Nome',{exact:true}).fill('Aula avulsa de moto');
  await page.getByLabel('Preço à vista (R$)').fill('120');
  await page.getByLabel('Valor total parcelado (R$)').fill('130');
  await page.getByRole('button',{name:'Salvar no site'}).click();
  await expect(page.getByRole('heading',{name:'Aula avulsa de moto'})).toBeVisible();
  expect(saved).toMatchObject({category:'A',lessons_a:1,lessons_b:0,price_cents:12000,card_total_cents:13000,pricing_demo:false});
});

test('student catalog lists registered single lesson and opens purchase dialog', async ({page}) => {
  await mock(page);
  await page.route('**/rest/v1/packages*',r=>r.fulfill({json:[{id:'single',name:'Aula avulsa de carro',category:'B',lessons_a:0,lessons_b:1,price_cents:12000,card_total_cents:13000,card_installments:2,active:true,pricing_demo:true}]}));
  await page.goto('/aluno');
  await page.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Comprar aulas',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Aula avulsa de carro'})).toBeVisible();
  await expect(page.getByText('R$ 120,00',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Forma de pagamento')).toHaveCount(0);
  await expect(page.getByText('Valores fictícios',{exact:false})).toHaveCount(0);
  await page.getByRole('button',{name:'Contratar 1 aula'}).click();
  const popup=page.getByRole('dialog',{name:'Contratar Aula avulsa de carro'});
  await expect(popup).toBeVisible();
  await expect(popup.getByLabel('Forma de pagamento')).toBeVisible();
  await expect(popup.getByText('R$ 120,00',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
});

test('admin day popup books a free slot',async({page})=>{
 await mock(page,false,true);
 const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const slot={id:'slot-popup',instructor_id:'instructor1',vehicle_id:'vehicle1',category:'B',active:true,starts_at:tomorrow+'T14:00:00-03:00',ends_at:tomorrow+'T15:00:00-03:00',interval_minutes:10};
 let delayAvailability=false;
 await page.route('**/rest/v1/rpc/available_slots',async r=>{if(delayAvailability)await new Promise(resolve=>setTimeout(resolve,700));await r.fulfill({json:r.request().postDataJSON().p_category==='B'&&r.request().postDataJSON().p_day===tomorrow?[slot]:[]});});
 await page.route('**/rest/v1/availability_slots*',r=>{const query=new URL(r.request().url()).searchParams;return r.fulfill({json:query.has('starts_at')?[slot]:[]});});
 await page.route('**/rest/v1/rpc/meeting_point_options',r=>r.fulfill({json:[{id:'point1',name:'Centro',address:'Praca central'}]}));
 await page.route('**/rest/v1/meeting_points*',r=>r.fulfill({json:[{id:'point1'},{id:'point2',name:'Praça Norte',active:true,instructor_id:'instructor1',category:'A+B',weekdays:[0,1,2,3,4,5,6],opens:'08:00:00',closes:'14:30:00'}]}));
 let booked, attempts=0;
 await page.route('**/rest/v1/rpc/book_lesson',r=>{booked=r.request().postDataJSON();attempts++;return attempts===1?r.fulfill({status:400,json:{code:'P0001',message:'Saldo insuficiente para esta categoria.'}}):r.fulfill({json:'lesson1'});});
 await page.goto('/admin');await page.getByLabel('E-mail administrativo').fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Agenda',exact:true}).click();
 const otherDay=new Date(tomorrow+'T12:00:00Z');otherDay.setUTCDate(otherDay.getUTCDate()+(otherDay.getUTCDay()===0?-1:1));
 await page.locator('input[type=date]').first().fill(otherDay.toISOString().slice(0,10));
 await expect(page.getByRole('button',{name:'Agendar',exact:true})).toBeVisible();
 delayAvailability=true;
 await page.getByRole('button',{name:'Agendar',exact:true}).click();
 const popup=page.getByRole('dialog',{name:'Agendar aula para aluno'});
 await expect(popup).toBeVisible();
 await expect(popup.getByLabel('Horário livre',{exact:true})).toHaveValue('slot-popup');
 await popup.getByLabel('Aluno',{exact:true}).selectOption('student1');
 await popup.getByText(/Por que outros pontos/).click();
 await expect(popup.getByText(/atende das 08:00 às 14:30/)).toBeVisible();
 await expect(popup.getByLabel('Horário livre',{exact:true})).toHaveValue('slot-popup');
 await expect(popup.getByRole('button',{name:'Confirmar agendamento',exact:true})).toBeEnabled();
 await popup.getByRole('button',{name:'Confirmar agendamento',exact:true}).click();
 await expect(popup.getByRole('status')).toContainText('Saldo insuficiente');
 await expect(popup).toBeVisible();
 await popup.getByRole('button',{name:'Confirmar agendamento',exact:true}).click();
 await expect(popup).toHaveCount(0);
 expect(booked).toEqual({p_student:'student1',p_slot:'slot-popup',p_point:'point1'});
 const lesson={...slot,id:'lesson1',student_id:booked.p_student,status:'scheduled',meeting_point:{name:'Centro',address:'Praca central'}};
 await verifyInstructorAgenda(page,lesson);
 const student=await page.context().browser().newPage({baseURL:new URL(page.url()).origin});
 try {
  await mock(student);
  await student.route('**/rest/v1/terms_acceptances*',r=>r.fulfill({json:[{version:'2026-11-07'}]}));
  await student.route('**/rest/v1/lessons*',r=>r.fulfill({json:[lesson]}));
  await student.goto('/aluno');
  await student.getByLabel('E-mail',{exact:true}).fill('aluno@example.com');
  await student.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
  await student.getByRole('button',{name:'Entrar',exact:true}).click();
  await student.getByRole('navigation',{name:'Área do aluno'}).getByRole('button',{name:'Minha agenda',exact:true}).click();
  await expect(student.getByText('Ponto de encontro: Centro',{exact:true})).toBeVisible();
 } finally {await student.close();}
});
test('admin journey records step and keeps ficha open',async({page})=>{
 await mock(page,false,true);
 const student={id:'student1',name:'Aluno Teste',active:true,category:'B',onboarding_steps:{},onboarding_sources:{},ladv_documents:{}};
 let sent;
 await page.route('**/rest/v1/students*',r=>r.fulfill({json:new URL(r.request().url()).searchParams.has('id')?student:[student]}));
 await page.route('**/rest/v1/rpc/admin_set_journey_status',r=>{
  sent=r.request().postDataJSON();
  if(sent.p_status==='pending'){delete student.onboarding_steps[sent.p_step];}else{student.onboarding_steps[sent.p_step]='2026-12-02';}
  student.onboarding_sources[sent.p_step]='admin';
  return r.fulfill({json:null});
 });
 await page.goto('/admin');
 await page.getByLabel('E-mail administrativo').fill('admin@example.com');
 await page.getByLabel('Senha',{exact:true}).fill('senha-teste-123');
 await page.getByRole('button',{name:'Entrar no painel',exact:true}).click();
 await page.getByRole('button',{name:'Alunos',exact:true}).click();
 await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'Preencher jornada do aluno',exact:true}).click();
 await dialog.getByLabel('Status da etapa').first().selectOption('completed');
 await expect(dialog.getByRole('button',{name:'Salvar status da etapa'}).first()).toBeEnabled();
 await dialog.getByRole('button',{name:'Salvar status da etapa'}).first().click();
 await expect(dialog.getByText('Registrado pela equipe',{exact:true})).toBeVisible();
 expect(sent).toEqual({p_student:'student1',p_step:'initial_application',p_status:'completed',p_reason:'Etapa marcada como concluída pela administração.'});
 await dialog.getByRole('button',{name:'Fechar ficha',exact:true}).click();
 await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
 await expect(dialog.getByText('Registrado pela equipe',{exact:true})).toBeVisible();
 await expect(dialog.getByText('1 de 9 etapas informadas',{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Preencher jornada do aluno',exact:true}).click();
 await dialog.getByRole('button',{name:/Preencha o requerimento inicial/}).click();
 await dialog.getByLabel('Status da etapa').first().selectOption('pending');
 await dialog.getByLabel('Motivo da alteração').first().fill('Corrigir registro anterior');
 page.once('dialog',d=>d.dismiss());
 await dialog.getByRole('button',{name:'Salvar status da etapa'}).first().click();
 expect(sent.p_status).toBe('completed');
 page.once('dialog',d=>d.accept());
 await dialog.getByRole('button',{name:'Salvar status da etapa'}).first().click();
 await expect.poll(()=>sent.p_status).toBe('pending');
 await expect(dialog.getByText('Registrado pela equipe',{exact:true})).toHaveCount(0);

 await expect(dialog).toBeVisible();
});
async function verifyInstructorAgenda(source, lesson) {
 const instructor=await source.context().browser().newPage({baseURL:new URL(source.url()).origin});
 try {
  await mock(instructor);
  let visible=false;
  await instructor.route('**/rpc/instructor_portal',r=>r.fulfill({json:{instructor:{name:'Emerson',category:'B',city:'Teste'},lessons:visible?[{...lesson,student_name:'Aluno Teste',vehicle_name:'Mobi'}]:[]}}));
  await instructor.goto('/instrutor');
  await instructor.getByLabel('E-mail',{exact:true}).fill('instrutor@example.com');
  await instructor.getByLabel('Senha',{exact:true}).fill('teste123456');
  await instructor.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(instructor.locator('.instructor-empty')).toBeVisible();
  visible=true;
  await instructor.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await instructor.getByRole('button',{name:'Agenda',exact:true}).click();
  await instructor.locator('.instructor-lesson').filter({hasText:'Aluno Teste'}).click();
  await expect(instructor.getByRole('region',{name:'Detalhes da aula'})).toContainText(lesson.meeting_point.name);
 } finally {await instructor.close();}
}
