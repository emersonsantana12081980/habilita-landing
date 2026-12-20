import {jsPDF} from 'jspdf';

const zone={timeZone:'America/Sao_Paulo'};
const date=value=>new Date(value).toLocaleDateString('pt-BR',zone);
const time=value=>new Date(value).toLocaleTimeString('pt-BR',{...zone,timeStyle:'short'});
const clean=value=>String(value).replace(/\s+/g,' ').trim();

export function schedulePdf(student,lessons,data,safeMapsUrl,lessonStatus){
  const doc=new jsPDF({unit:'mm',format:'a4'});
  const navy='#102541',green='#087044';
  const issued=new Date();
  let y;
  function font(size,bold=false,color=navy){
    doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(color);
  }
  function header(){
    doc.setFillColor(navy).rect(0,0,210,26,'F');
    doc.setFillColor('#14b879').rect(0,26,210,1.1,'F');
    font(17,true,'#ffffff');
    doc.text('HABILITA+',15,16);
    font(13,false,'#ffffff');
    doc.text('Agenda de aulas práticas',195,16,{align:'right'});
    font(14,true);
    const name=doc.splitTextToSize(clean(student.name),180);
    doc.text(name,15,37);
    y=37+name.length*6;
    font(10,false,green);
    doc.text(lessons.length+' '+(lessons.length===1?'aula':'aulas')+'   |   Horário de Brasília',15,y);
    y+=10;
  }
  header();
  for(const [index,lesson] of lessons.entries()){
    const point=lesson.meeting_point;
    const map=safeMapsUrl(point?.maps_url);
    const instructor=data.instructors?.find(i=>i.id===lesson.instructor_id)?.name;
    const vehicle=data.vehicles?.find(v=>v.id===lesson.vehicle_id)?.name;
    const category=lesson.category==='A'?'Moto (A)':lesson.category==='B'?'Carro (B)':lesson.category;
    font(10);
    const lines=[
      [instructor && 'Instrutor(a) '+instructor,vehicle].filter(Boolean).join('  |  '),
      'Encontro: '+([point?.name,point?.address].filter(Boolean).join(' - ')||'combine com a equipe'),
      point?.instructions
    ].filter(Boolean).flatMap(s=>doc.splitTextToSize(clean(s),178));
    if(y+15+lines.length*5+(map?6:0)>276){doc.addPage();header();}
    const cancelled=lesson.status==='cancelled';
    doc.setFillColor(cancelled?'#fee2e2':'#eaf5ef').roundedRect(15,y,180,10,2,2,'F');
    font(11,true);
    const weekday=new Date(lesson.starts_at).toLocaleDateString('pt-BR',{...zone,weekday:'long'});
    doc.setFillColor(green).roundedRect(15,y,13,10,2,2,'F');
    doc.setTextColor('#ffffff');
    doc.text(String(index+1).padStart(2,'0'),21.5,y+6.6,{align:'center'});
    doc.setTextColor(navy);
    doc.text(date(lesson.starts_at)+' · '+weekday,32,y+6.6);
    doc.text(time(lesson.starts_at)+(lesson.ends_at?' às '+time(lesson.ends_at):''),112,y+6.6);
    font(10,true,cancelled?'#991b1b':navy);
    doc.text(category+' · '+lessonStatus[lesson.status],192,y+6.6,{align:'right'});
    y+=16;
    font(10);
    for(const line of lines){
      if(y>275){doc.addPage();header();font(10);}
      doc.text(line,18,y);
      y+=5;
    }
    if(map){
      if(y>275){doc.addPage();header();}
      font(10,true,green);
      doc.textWithLink('Abrir no Google Maps',18,y,{url:map});
      y+=6;
    }
    y+=4;
  }
  const total=doc.getNumberOfPages();
  for(let i=1;i<=total;i++){
    doc.setPage(i);
    font(9,false,'#475569');
    doc.text('Emitido em '+date(issued)+' às '+time(issued)+'   |   Consulte alterações na Área do Aluno.',15,287);
    doc.text(i+' / '+total,195,287,{align:'right'});
  }
  return doc;
}
