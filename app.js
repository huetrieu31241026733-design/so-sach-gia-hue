import * as cloud from './cloud.js';
import {readFile,normalize,money,date} from './imports.js';
const legacyKey='gia-hue-books-v1';
const pages={home:['◫','Tổng quan'],buy:['⇣','Hóa đơn mua'],sell:['⇡','Hóa đơn bán'],bank:['▤','Sao kê ngân hàng'],cash:['▣','Quỹ tiền mặt'],contracts:['▧','Hợp đồng'],costs:['◉','Chi phí'],ar:['≡','Công nợ']};
const empty=()=>({invoices:[],moves:[],contracts:[],costs:[],accounts:[{id:'cash',name:'Tiền mặt',type:'cash',opening:0},{id:'bank',name:'Ngân hàng',type:'bank',opening:0}]});
const $=s=>document.querySelector(s);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=x=>new Intl.NumberFormat('vi-VN').format(x||0)+' ₫';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
const uid=()=>crypto.randomUUID();
let db=empty(), page='home', term='', month='', group='', currentForm, pickMode, timer;
let ready=false, role='', rev=0, busy=false;
function notify(message){$('#notice').textContent=message;clearTimeout(timer);timer=setTimeout(()=>$('#notice').textContent='',6500);}
function accept(result){
  role=result.role;
  rev=result.revision;
  db=result.state||empty();
  ready=true;
}
async function commit(change,message='Đã lưu vào sổ chung.',restore=false){
  if(!ready||role==='viewer')throw Error('Tài khoản này chỉ được xem sổ.');
  if(busy)throw Error('Đang lưu thay đổi trước đó.');
  const next=structuredClone(db);
  change(next);
  busy=true;
  try{
    rev=await cloud.rpc('gia_hue_save',{expected:rev,next_state:next,restore});
    db=next;
    render();
    notify(message);
  }catch(e){
    if(e.code==='40001'){
      accept(await cloud.rpc('gia_hue_read'));
      render();
      invoiceQueue.pending=null;
      if($('#modal').open)$('#modal').close();
      throw Error('Người khác vừa lưu trước m. Sổ đã được cập nhật. Mở lại bản ghi để sửa trên dữ liệu mới.');
    }
    throw e;
  }finally{busy=false;}
}
const acc=id=>db.accounts.find(x=>x.id===id);
const job=id=>db.contracts.find(x=>x.id===id);
const doc=id=>db.invoices.find(x=>x.id===id);
const expense=id=>db.costs.find(x=>x.id===id);
const sum=(rows,fn)=>rows.reduce((n,row)=>n+fn(row),0);
const linked=(id,kind='invoice')=>sum(db.moves.filter(x=>x.link===kind+':'+id),x=>x.amount);
const balance=(a,monthLimit='')=>a.opening+sum(db.moves.filter(m=>!monthLimit||m.date.slice(0,7)<=monthLimit),m=>(m.to===a.id?m.amount:0)-(m.from===a.id?m.amount:0));
const byDate=(a,b)=>b.date.localeCompare(a.date);
const contractName=id=>job(id)?.name||'Chi phí chung / chưa gán';
const tag=text=>'<span class="tag">'+esc(text)+'</span>';
const btn=(text,action,primary=false)=>'<button type="button" data-action="'+esc(action)+'"'+(primary?' class="primary"':'')+'>'+esc(text)+'</button>';
const canDelete=()=>role==='owner'||role==='editor';
const deleteButton=(type,id)=>canDelete()?' '+btn('Xóa','delete:'+type+':'+id):'';
const deleteRecords={
  invoice:{collection:'invoices',label:'hóa đơn',name:r=>[r.serial,r.number].filter(Boolean).join(' / '),blocked:id=>db.moves.some(m=>m.link==='invoice:'+id)},
  contract:{collection:'contracts',label:'hợp đồng',name:r=>[r.code,r.name].filter(Boolean).join(' · '),blocked:id=>[...db.invoices,...db.costs].some(r=>r.contract===id)},
  cost:{collection:'costs',label:'chi phí',name:r=>r.note||r.ref,blocked:id=>db.moves.some(m=>m.link==='cost:'+id)},
  move:{collection:'moves',label:'giao dịch',name:r=>r.note||r.ref,blocked:()=>false}
};
function confirmDelete(type,id){
  if(!canDelete())throw Error('Tài khoản này chỉ có quyền xem.');
  const item=Object.hasOwn(deleteRecords,type)?deleteRecords[type]:null;
  const row=item&&db[item.collection].find(record=>record.id===id);
  if(!row)throw Error('Bản ghi này không còn trong sổ.');
  if(item.blocked(id))throw Error('Gỡ liên kết với các chứng từ hoặc giao dịch liên quan trước khi xóa.');
  const name=item.name(row);
  const description=name?' <strong>'+esc(name)+'</strong>':'';
  const consequence=type==='move'?' Số dư và các khoản thanh toán liên quan sẽ được tính lại.':'';
  form('Xác nhận xóa '+item.label,
    '<p class="wide warn">Xóa '+item.label+description+' khỏi sổ chung?'+consequence+'</p>',
    ()=>commit(next=>{next[item.collection]=next[item.collection].filter(record=>record.id!==id);},'Đã xóa '+item.label+' khỏi sổ chung.'),
    '', '', 'Xác nhận xóa');
}
const cell=(x)=>'<td>'+esc(x)+'</td>';
const amountCell=x=>'<td class="money">'+fmt(x)+'</td>';
function table(headers,rows,message='Chưa có dữ liệu.'){
  return rows.length?'<div class="scroll"><table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row+'</tr>').join('')+'</tbody></table></div>':'<p class="empty">'+esc(message)+'</p>';
}
function panel(title,content,action=''){return '<article class="panel"><div class="panel-head"><h2>'+esc(title)+'</h2>'+action+'</div>'+content+'</article>';}
function inMonth(r){return !month||r.date?.startsWith(month);}
function show(r,fields){return inMonth(r)&&(!term||normalize(fields.join(' ')).includes(normalize(term)))&&(!group||[r.contract,r.from,r.to].includes(group));}
function route(){const target=location.hash.slice(1);page=Object.hasOwn(pages,target)?target:'home';term=group='';if(ready)render();}
window.addEventListener('hashchange',route);
function filters(type){
  const options=type==='accounts'?db.accounts.filter(x=>x.type===page):db.contracts;
  return '<div class="filters"><input id="search" type="search" placeholder="Tìm số chứng từ, tên, diễn giải" aria-label="Tìm kiếm" value="'+esc(term)+'"><input id="month" type="month" aria-label="Kỳ theo dõi" value="'+esc(month)+'">'+(options.length?'<select id="group" aria-label="Lọc theo danh mục"><option value="">'+(type==='accounts'?'Mọi tài khoản':'Mọi công trình')+'</option>'+options.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===group?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select>':'')+btn('Xóa bộ lọc','clear')+'</div>';
}
function render(){
  $('#identity').textContent=cloud.email()+' · '+({owner:'Chủ sổ',editor:'Nhập liệu',viewer:'Chỉ xem'}[role]||'');
  for(const button of document.querySelectorAll('[data-owner]'))button.hidden=role!=='owner';
  $('#nav').innerHTML=Object.entries(pages).map(([key,[icon,label]])=>'<a href="#'+key+'" '+(page===key?'aria-current="page"':'')+'><span aria-hidden="true">'+icon+'</span>'+label+'</a>').join('');
  $('#title').textContent=pages[page][1];
  const isInvoice=['buy','sell'].includes(page), isMoney=['bank','cash'].includes(page);
  $('#actions').innerHTML=page==='home'?btn('Nhập hóa đơn mua','import:buy')+btn('+ Thu / chi','new:move',true):page==='ar'?btn('Xuất CSV','export'):btn('Xuất CSV','export')+(isInvoice||page==='bank'?btn('Import tệp','import:'+page):'')+btn(isInvoice?'+ Hóa đơn':isMoney?'+ Giao dịch':page==='costs'?'+ Chi phí':'+ Hợp đồng','new:'+(isInvoice?'invoice':isMoney?'move':page==='costs'?'cost':'contract'),true);
  if(role==='viewer')$('#actions').innerHTML=page==='home'?'':btn('Xuất CSV','export');
  $('#view').innerHTML=(page==='home'?dashboard():page==='ar'?filters('jobs')+debts():filters(isMoney?'accounts':'jobs')+'<div id="results">'+results()+'</div>');
}
function filteredInvoices(kind=page){return db.invoices.filter(x=>x.kind===kind&&show(x,[x.number,x.serial,x.party,x.tax,x.note,contractName(x.contract),...(x.lines||[]).map(l=>l.label)])).sort(byDate);}
function filteredMoves(kind=page){return db.moves.filter(x=>[acc(x.from)?.type,acc(x.to)?.type].includes(kind)&&show(x,[x.ref,x.note,x.party,acc(x.from)?.name,acc(x.to)?.name])).sort(byDate);}
function filteredCosts(){return db.costs.filter(x=>show(x,[x.ref,x.note,x.party,x.category,contractName(x.contract)])).sort(byDate);}
function filteredContracts(){return db.contracts.filter(x=>show({...x,contract:x.id},[x.code,x.name,x.party,x.note])).sort(byDate);}
function debts(){
  const rows=db.invoices.filter(x=>x.total>linked(x.id)&&show(x,[x.party,x.number,x.note,contractName(x.contract)])).sort(byDate);
  return '<div class="cards">'+card('Phải thu',fmt(sum(rows.filter(x=>x.kind==='sell'),x=>x.total-linked(x.id))))+card('Phải trả',fmt(sum(rows.filter(x=>x.kind==='buy'),x=>x.total-linked(x.id))))+'</div>'+panel('Hóa đơn còn số dư',table(['Hạn thanh toán','Chứng từ','Đối tác','Loại','Đã thanh toán','Còn lại',''],rows.map(x=>cell(x.due||'—')+cell(x.number)+cell(x.party)+cell(x.kind==='buy'?'Phải trả':'Phải thu')+amountCell(linked(x.id))+amountCell(x.total-linked(x.id))+'<td>'+btn('Ghi thanh toán','pay:invoice:'+x.id)+'</td>')));
}
function results(){
  if(['buy','sell'].includes(page))return panel('Danh sách hóa đơn',table(['Ngày','Ký hiệu / Số','Đối tác','Diễn giải','Công trình','Tổng tiền','Còn lại',''],filteredInvoices().map(x=>cell(x.date)+cell([x.serial,x.number].filter(Boolean).join(' / '))+cell(x.party)+cell(x.note)+cell(x.contract?contractName(x.contract):'—')+amountCell(x.total)+amountCell(x.total-linked(x.id))+'<td>'+btn('Mở','edit:invoice:'+x.id)+deleteButton('invoice',x.id)+' '+(x.total>linked(x.id)?btn('Thanh toán','pay:invoice:'+x.id):'')+'</td>'),'Nhập tay hoặc import XML, PDF hay bảng Excel.'));
  if(['bank','cash'].includes(page)){
    const rows=filteredMoves();
    return '<div class="cards">'+db.accounts.filter(a=>a.type===page&&(!group||group===a.id)).map(a=>card(a.name,fmt(balance(a,month)))).join('')+'</div>'+panel('Tài khoản và số dư đầu kỳ',table(['Tên','Số dư đầu kỳ',''],db.accounts.filter(a=>a.type===page).map(a=>cell(a.name)+amountCell(a.opening)+'<td>'+btn('Sửa','edit:account:'+a.id)+'</td>')),page==='bank'?btn('+ Tài khoản','new:account'):'')+panel('Giao dịch',table(['Ngày','Mã giao dịch','Diễn giải','Thu vào','Chi ra','Liên kết',''],rows.map(m=>{
      const includes=id=>acc(id)?.type===page&&(!group||group===id);
      return cell(m.date)+cell(m.ref)+cell(m.note)+amountCell(includes(m.to)?m.amount:0)+amountCell(includes(m.from)?m.amount:0)+cell(linkLabel(m.link)||(m.from&&m.to?'Chuyển nội bộ':'Chưa đối chiếu'))+'<td>'+btn('Mở / đối chiếu','edit:move:'+m.id)+deleteButton('move',m.id)+'</td>';
    })));
  }
  if(page==='contracts')return panel('Công trình và hợp đồng',table(['Số hợp đồng','Tên công trình','Khách hàng','Hạn hoàn thành','Trạng thái','Giá trị hợp đồng','Đã thu',''],filteredContracts().map(x=>cell(x.code)+cell(x.name)+cell(x.party)+cell(x.due)+'<td>'+tag(x.status)+'</td>'+amountCell(x.amount)+amountCell(sum(db.invoices.filter(i=>i.kind==='sell'&&i.contract===x.id),i=>linked(i.id)))+'<td>'+btn('Mở','edit:contract:'+x.id)+deleteButton('contract',x.id)+'</td>')));
  if(page==='costs'){
    const invoices=filteredInvoices('buy');
    const items=filteredCosts().map(x=>cell(x.date)+cell(x.ref)+cell(x.note)+cell(x.category)+cell(contractName(x.contract))+amountCell(x.amount)+amountCell(linked(x.id,'cost'))+'<td>'+btn('Mở','edit:cost:'+x.id)+deleteButton('cost',x.id)+' '+(x.amount>linked(x.id,'cost')?btn('Chi tiền','pay:cost:'+x.id):'')+'</td>');
    return '<div class="cards">'+card('Chi phí ngoài hóa đơn',fmt(sum(filteredCosts(),x=>x.amount)))+card('Hóa đơn mua',fmt(sum(invoices,x=>x.total)))+'</div>'+panel('Chi phí ngoài hóa đơn',table(['Ngày','Chứng từ','Diễn giải','Nhóm','Công trình','Số tiền','Đã chi',''],items),'')+panel('Chi phí từ hóa đơn mua',table(['Ngày','Hóa đơn','Nhà cung cấp','Công trình','Tổng tiền',''],invoices.map(x=>cell(x.date)+cell(x.number)+cell(x.party)+cell(contractName(x.contract))+amountCell(x.total)+'<td>'+btn('Mở hóa đơn','edit:invoice:'+x.id)+deleteButton('invoice',x.id)+'</td>')));
  }
  return '';
}
function card(name,value){return '<div class="card"><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong></div>';}
function dashboard(){
  const sales=db.invoices.filter(x=>x.kind==='sell'&&inMonth(x)), buy=db.invoices.filter(x=>x.kind==='buy'&&inMonth(x)), costs=db.costs.filter(inMonth);
  const cost=sum(buy,x=>x.total)+sum(costs,x=>x.amount);
  const cash=sum(db.accounts.filter(x=>x.type==='cash'),a=>balance(a,month)), bank=sum(db.accounts.filter(x=>x.type==='bank'),a=>balance(a,month));
  const jobs=db.contracts.map(x=>({name:x.name,sale:sum(sales.filter(i=>i.contract===x.id),i=>i.total),cost:sum(buy.filter(i=>i.contract===x.id),i=>i.total)+sum(costs.filter(i=>i.contract===x.id),i=>i.amount)}));
  const last=[...db.moves].filter(inMonth).sort(byDate).slice(0,6);
  return '<div class="hero"><div><h2>Sổ sách kinh doanh</h2><p>Theo dõi hóa đơn, công trình và dòng tiền.</p></div><input id="month" type="month" aria-label="Kỳ theo dõi" value="'+esc(month)+'"></div><div class="cards">'+card('Doanh thu hóa đơn',fmt(sum(sales,x=>x.total)))+card('Chi phí ghi nhận',fmt(cost))+card('Tiền mặt cuối kỳ',fmt(cash))+card('Ngân hàng cuối kỳ',fmt(bank))+'</div>'+panel('Doanh thu và chi phí theo công trình',table(['Công trình','Doanh thu hóa đơn','Chi phí đã gán','Chênh lệch'],jobs.map(x=>cell(x.name)+amountCell(x.sale)+amountCell(x.cost)+amountCell(x.sale-x.cost)),'Thêm hợp đồng để bắt đầu theo dõi theo công trình.'),'<a href="#contracts">Xem hợp đồng</a>')+panel('Giao dịch gần đây',table(['Ngày','Diễn giải','Loại','Số tiền'],last.map(x=>cell(x.date)+cell(x.note)+cell(x.from&&x.to?'Chuyển nội bộ':x.to?'Thu':'Chi')+amountCell(x.amount)),'Chưa có giao dịch thu chi.'));
}
function linkLabel(link){
  const [kind,id]=(link||'').split(':');
  return kind==='invoice'?(doc(id)?'HĐ '+doc(id).number:''):expense(id)?.note||'';
}
const field=(name,label,value='',type='text',required=false,wide=false)=>'<label class="'+(wide?'wide':'')+'">'+esc(label)+'<input name="'+name+'" type="'+type+'" '+(type==='number'?'step="any" min="0" ':'')+(required?'required ':'')+'value="'+esc(value)+'"></label>';
const select=(name,label,value,options)=>'<label>'+esc(label)+'<select name="'+name+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
const options=(rows,label='name')=>rows.map(x=>[x.id,x[label]]);
const jobs=()=>[['','Chưa gán'],...options(db.contracts)];
const accounts=()=>[['','Chọn tài khoản'],...options(db.accounts)];
function form(title,body,save,extra='',deleteAction='',submitLabel='Lưu'){
  currentForm=save;
  $('#modal-body').innerHTML='<div class="panel-head"><h2>'+esc(title)+'</h2>'+btn('Đóng','close')+'</div>'+extra+'<form id="editor"><div class="form-grid">'+body+'</div><div class="buttons form-actions">'+(deleteAction?btn('Xóa',deleteAction):'')+btn('Hủy','close')+'<button class="primary" type="submit">'+esc(submitLabel)+'</button></div></form>';
  if(!$('#modal').open)$('#modal').showModal();
}
const idDate=(v)=>date(v)||today();
function invoiceForm(row={}){
  const kind=row.kind|| (page==='sell'?'sell':'buy');
  const rows=(row.lines||[]).map(lineHtml).join('');
  form(row.id?'Chi tiết hóa đơn':'Nhập hóa đơn',
    select('kind','Loại hóa đơn',kind,[['buy','Mua vào'],['sell','Bán ra']])+field('date','Ngày hóa đơn',row.date||today(),'date',true)+field('serial','Ký hiệu',row.serial)+field('number','Số hóa đơn',row.number,'text',true)+field('party','Tên đối tác',row.party,'text',true)+field('tax','Mã số thuế đối tác',row.tax)+select('contract','Hợp đồng / công trình',row.contract,jobs())+field('due','Hạn thanh toán',row.due,'date')+field('note','Diễn giải',row.note,'text',false,true)+'<div class="wide"><div class="panel-head"><strong>Hàng hóa, dịch vụ</strong>'+btn('+ Dòng','addline')+'</div><div id="lines">'+rows+'</div></div>'+field('net','Trước thuế',row.net??'','number')+field('vat','Thuế GTGT',row.vat??'','number')+field('total','Tổng thanh toán',row.total??'','number',true)+btn('Cộng tiền hàng','calc-lines'),
    async(f,el)=>{
      const lines=getLines(el);
      const entry={...row,...f,lines,id:row.id||uid(),total:Number(f.total),net:f.net===''?Number(f.total)-Number(f.vat):Number(f.net),vat:Number(f.vat)};
      if(entry.total<=0||entry.net<0||Math.abs(entry.net+entry.vat-entry.total)>1)throw Error('Tổng thanh toán phải bằng tiền trước thuế cộng thuế GTGT.');
      if(entry.total<linked(entry.id))throw Error('Tổng hóa đơn thấp hơn số tiền đã thanh toán.');
      if(row.id&&row.kind!==entry.kind&&linked(row.id))throw Error('Gỡ thanh toán trước khi đổi loại hóa đơn.');
      if(db.invoices.some(x=>duplicateInvoice(x,entry)&&x.id!==entry.id))throw Error('Hóa đơn này đã có trong sổ.');
      await commit(d=>replace(d.invoices,entry));if(page!==entry.kind)location.hash=entry.kind;
    },(row.source?'<p class="muted">Nguồn: '+esc(row.source)+'</p>':'')+(row.warning?'<p class="warn">'+esc(row.warning)+'</p>':''),row.id?'delete:invoice:'+row.id:'');
}
function duplicateInvoice(a,b){
  return a.kind===b.kind&&normalize(a.serial)===normalize(b.serial)&&String(a.number).replace(/^0+/,'')===String(b.number).replace(/^0+/,'')&&normalize(a.tax||a.party)===normalize(b.tax||b.party);
}
function lineHtml(l={}){
  return '<div class="rowline">'+field('lineLabel','Hàng hóa / dịch vụ',l.label)+field('lineQty','SL',l.qty??1,'number')+field('linePrice','Đơn giá',l.price??0,'number')+field('lineAmount','Thành tiền',l.amount??'','number')+btn('Bỏ','remove-line')+'</div>';
}
function getLines(el){return [...el.querySelectorAll('.rowline')].map(r=>{
  const get=n=>r.querySelector('[name='+n+']').value;
  const qty=Number(get('lineQty')),price=Number(get('linePrice'));
  return {label:get('lineLabel').trim(),qty,price,amount:get('lineAmount')===''?qty*price:Number(get('lineAmount'))};
}).filter(x=>x.label);}
function replace(rows,row){const i=rows.findIndex(x=>x.id===row.id);if(i===-1)rows.push(row);else rows[i]=row;}
function contractForm(r={}){
  form(r.id?'Sửa hợp đồng':'Thêm hợp đồng',field('code','Số hợp đồng',r.code,'text',true)+field('name','Tên công trình / hợp đồng',r.name,'text',true)+field('party','Khách hàng',r.party,'text',true)+field('amount','Giá trị hợp đồng',r.amount,'number',true)+field('date','Ngày ký',r.date||today(),'date',true)+field('due','Hạn hoàn thành',r.due,'date')+select('status','Trạng thái',r.status,[['Đang thực hiện','Đang thực hiện'],['Đã nghiệm thu','Đã nghiệm thu'],['Đã thanh lý','Đã thanh lý'],['Tạm dừng','Tạm dừng']])+field('note','Ghi chú',r.note,'text',false,true),async(f)=>{
    if(db.contracts.some(x=>x.id!==r.id&&normalize(x.code)===normalize(f.code)))throw Error('Số hợp đồng đã tồn tại.');
    if(f.due&&f.due<f.date)throw Error('Hạn hoàn thành phải từ ngày ký.');
    await commit(d=>replace(d.contracts,{...f,id:r.id||uid(),amount:Number(f.amount)}));
  },'',r.id?'delete:contract:'+r.id:'');
}
function costForm(r={}){
  form(r.id?'Sửa chi phí':'Ghi chi phí ngoài hóa đơn',field('date','Ngày chứng từ',r.date||today(),'date',true)+field('ref','Số chứng từ',r.ref)+field('party','Người nhận / nhà cung cấp',r.party)+select('contract','Công trình',r.contract,jobs())+select('category','Nhóm chi phí',r.category,['Vật tư','Nhân công','Vận chuyển','Thuê ngoài','Chi phí chung','Khác'].map(x=>[x,x]))+field('amount','Số tiền',r.amount,'number',true)+field('note','Diễn giải',r.note,'text',true,true),async(f)=>{
    if(Number(f.amount)<=0||Number(f.amount)<linked(r.id,'cost'))throw Error('Số tiền phải dương và không thấp hơn khoản đã chi.');
    await commit(d=>replace(d.costs,{...f,id:r.id||uid(),amount:Number(f.amount)}));
  },'',r.id?'delete:cost:'+r.id:'');
}
function accountForm(r={}){
  form(r.id?'Sửa tài khoản':'Thêm tài khoản ngân hàng',field('name','Tên tài khoản / ngân hàng',r.name,'text',true)+field('opening','Số dư đầu kỳ',r.opening??0,'number',true),async(f)=>{
    await commit(d=>replace(d.accounts,{id:r.id||uid(),type:r.type||'bank',name:f.name,opening:Number(f.opening)}));
  },'<p class="muted">Số dư ngay trước giao dịch đầu tiên được nhập vào tài khoản này.</p>');
}
const linkOptions=()=>[['','Chưa đối chiếu'],...db.invoices.map(x=>['invoice:'+x.id,(x.kind==='buy'?'Chi HĐ ':'Thu HĐ ')+x.number+' · '+x.party+' · '+fmt(Math.max(0,x.total-linked(x.id)))]),...db.costs.map(x=>['cost:'+x.id,'Chi phí · '+x.note])];
function moveForm(r={}){
  const type=r.from&&r.to?'transfer':r.from?'out':'in';
  const fallback=page==='bank'?'bank':'cash';
  form(r.id?'Giao dịch và đối chiếu':'Ghi thu / chi',
    field('date','Ngày giao dịch',r.date||today(),'date',true)+field('ref','Mã giao dịch / chứng từ',r.ref)+
    select('type','Loại giao dịch',type,[['in','Thu'],['out','Chi'],['transfer','Chuyển nội bộ']])+
    field('amount','Số tiền',r.amount,'number',true)+
    select('from','Từ tài khoản',r.from||fallback,accounts())+
    select('to','Vào tài khoản',r.to||(type==='transfer'?'':fallback),accounts())+
    select('link','Đối chiếu với chứng từ',r.link,linkOptions())+
    field('party','Đối tác',r.party)+field('note','Diễn giải',r.note,'text',true,true),
    async(f)=>{
      const m={...r,...f,id:r.id||uid(),amount:Number(f.amount),from:f.type==='in'?'':f.from,to:f.type==='out'?'':f.to};
      checkMove(m,f.type);
      if(m.ref&&db.moves.some(x=>x.id!==m.id&&sameMove(x,m)))throw Error('Mã giao dịch đã được ghi cho tài khoản này.');
      await commit(d=>replace(d.moves,m));
    },'',r.id?'delete:move:'+r.id:'');
  moveFields();
}
function moveFields(){
  const f=$('#editor');
  if(!f?.elements.type)return;
  const mode=f.elements.type.value;
  for(const name of ['from','to','link']){
    const el=f.elements[name],hidden=(name==='from'&&mode==='in')||(name==='to'&&mode==='out')||(name==='link'&&mode==='transfer');
    el.closest('label').hidden=hidden;
    el.closest('label').style.display=hidden?'none':'';
    if(name==='link'&&hidden)el.value='';
  }
}
function checkMove(m,type){
  if(!m.date||!Number.isFinite(m.amount)||m.amount<=0)throw Error('Cần ngày và số tiền giao dịch lớn hơn 0.');
  if((type!=='in'&&!acc(m.from))||(type!=='out'&&!acc(m.to))||(m.from&&m.to&&m.from===m.to))throw Error('Chọn đúng tài khoản nguồn và tài khoản đích.');
  if(!m.link)return;
  const [kind,id]=m.link.split(':'), target=kind==='invoice'?doc(id):expense(id);
  if(!target||type!==(kind==='invoice'&&target.kind==='sell'?'in':'out'))throw Error('Chiều thu / chi chưa khớp chứng từ.');
  const other=sum(db.moves.filter(x=>x.id!==m.id&&x.link===m.link),x=>x.amount);
  if(m.amount+other>(target.total??target.amount))throw Error('Số tiền đối chiếu vượt số còn lại.');
}
function sameMove(a,b){
  return a.from===b.from&&a.to===b.to&&a.date===b.date&&(a.ref&&b.ref?normalize(a.ref)===normalize(b.ref):a.amount===b.amount&&normalize(a.note)===normalize(b.note));
}
function pay(kind,id){
  const x=kind==='invoice'?doc(id):expense(id), isIn=x.kind==='sell';
  const remaining=(x.total??x.amount)-linked(id,kind);
  moveForm({date:today(),amount:remaining,from:isIn?'':'cash',to:isIn?'cash':'',link:kind+':'+id,note:kind==='invoice'?'Thanh toán hóa đơn '+x.number:x.note,party:x.party});
}
const download=(name,payload,mime)=>{const url=URL.createObjectURL(new Blob([payload],{type:mime})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);};
function saveCsv(name,rows){
  const encode=value=>{let str=String(value??'');if(typeof value==='string'&&/^[\s]*[=+@-]/.test(str))str="'"+str;return '"'+str.replaceAll('"','""')+'"';};
  download(name+'.csv','\uFEFF'+rows.map(r=>r.map(encode).join(';')).join('\r\n'),'text/csv;charset=utf-8');
}
const invoiceHeaders=['Ngày','Ký hiệu','Số hóa đơn','Đối tác','Mã số thuế','Diễn giải','Trước thuế','Thuế GTGT','Tổng thanh toán'];
const bankHeaders=['Ngày','Mã giao dịch','Diễn giải','Tiền vào','Tiền ra'];
const invoiceGrid=x=>[x.date,x.serial,x.number,x.party,x.tax,x.note,x.net,x.vat,x.total];
function exportCurrent(){
  if(['buy','sell'].includes(page))return saveCsv(page==='buy'?'Hoa_don_mua':'Hoa_don_ban',[invoiceHeaders, ...filteredInvoices().map(invoiceGrid)]);
  if(['bank','cash'].includes(page))return saveCsv(page==='bank'?'Sao_ke_ngan_hang':'So_quy_tien_mat',[[...bankHeaders,'Từ tài khoản','Vào tài khoản','Chứng từ'],...filteredMoves().map(x=>[x.date,x.ref,x.note,acc(x.to)?.type===page&&(!group||group===x.to)?x.amount:0,acc(x.from)?.type===page&&(!group||group===x.from)?x.amount:0,acc(x.from)?.name,acc(x.to)?.name,linkLabel(x.link)])]);
  if(page==='costs')return saveCsv('Chi_phi',[['Ngày','Chứng từ','Đối tác','Diễn giải','Nhóm','Công trình','Số tiền','Đã chi'],...filteredCosts().map(x=>[x.date,x.ref,x.party,x.note,x.category,contractName(x.contract),x.amount,linked(x.id,'cost')]),...filteredInvoices('buy').map(x=>[x.date,x.number,x.party,x.note,'Hóa đơn mua',contractName(x.contract),x.total,linked(x.id)])]);
  if(page==='contracts')return saveCsv('Hop_dong',[['Ngày ký','Số hợp đồng','Công trình','Khách hàng','Giá trị','Hạn','Trạng thái'],...filteredContracts().map(x=>[x.date,x.code,x.name,x.party,x.amount,x.due,x.status])]);
  if(page==='ar')return saveCsv('Cong_no',[['Loại','Số','Đối tác','Hạn thanh toán','Tổng tiền','Đã thanh toán','Còn lại'],...db.invoices.filter(x=>x.total>linked(x.id)&&show(x,[x.party,x.number,x.note,contractName(x.contract)])).map(x=>[x.kind==='sell'?'Phải thu':'Phải trả',x.number,x.party,x.due,x.total,linked(x.id),x.total-linked(x.id)])]);
}
const aliases={
 date:['ngày','ngày giao dịch','ngày hạch toán','ngày hóa đơn','ngày tháng năm','date','transaction date'],
 ref:['mã giao dịch','số tham chiếu','reference','số chứng từ','trace','số bút toán'],
 note:['diễn giải','nội dung','nội dung giao dịch','mô tả','description','tên hàng hóa dịch vụ'],
 in:['tiền vào','phát sinh có','ghi có','báo có','thu','credit','số tiền ghi có'],
 out:['tiền ra','phát sinh nợ','ghi nợ','báo nợ','chi','debit','số tiền ghi nợ'],
 signed:['số tiền','amount','số tiền giao dịch'],
 serial:['ký hiệu','ký hiệu hóa đơn','serial'],
 number:['số hóa đơn','số','invoice no','invoice number'],
 party:['đối tác','tên người bán','tên người mua','nhà cung cấp','khách hàng'],
 tax:['mã số thuế','mst','mã số thuế người bán','mã số thuế người mua'],
 net:['trước thuế','tiền trước thuế','tiền hàng','giá trị hhdv mua vào chưa có thuế gtgt','thành tiền trước thuế'],
 vat:['thuế gtgt','tiền thuế gtgt','tiền thuế','vat'],
 total:['tổng thanh toán','tổng tiền thanh toán','tổng cộng tiền thanh toán','tổng tiền'],
 qty:['số lượng','quantity'],price:['đơn giá','unit price']
};
const find=(row,key)=>row.findIndex(c=>aliases[key].some(a=>normalize(a)===normalize(c)));
const escFile=file=>file.name.split(/[\\/]/).pop();
function importPanel(mode){
  const bank=mode==='bank';
  form(bank?'Import sao kê ngân hàng':'Import hóa đơn', (bank?select('account','Tài khoản đối chiếu','bank',options(db.accounts.filter(a=>a.type==='bank'))):'')+
    '<label class="wide">Chọn tệp<input name="files" type="file" '+(bank?'accept=".xlsx,.csv,.tsv"':'accept=".xml,.pdf,.xlsx,.csv,.tsv" multiple')+' required></label>',async(f,el)=>{
    const account=f.account, files=[...el.elements.files.files];
    if(files.length>30)throw Error('Chọn tối đa 30 tệp mỗi lượt.');
    const parsed=[], errors=[];
    for(const file of files){
      try{
        const payload=await readFile(file);
        if(payload.invoice)parsed.push({invoice:payload.invoice,name:escFile(file)});
        if(payload.sheets)parsed.push({sheets:payload.sheets,name:escFile(file)});
      }catch(e){errors.push(escFile(file)+': '+e.message);}
    }
    if(!parsed.length)throw Error(errors.join(' | '));
    if(bank){const src=parsed[0];mapGrid(src,mode,account);}
    else if(parsed.length===1&&parsed[0].sheets)mapGrid(parsed[0],mode);
    else invoiceQueue(parsed,mode,errors);
    return false;
  },'<p class="muted">'+(bank?'Chọn Excel .xlsx hoặc CSV rồi chỉ định cột ngày, diễn giải và số tiền.':'XML hóa đơn điện tử điền cả dòng hàng. PDF có văn bản điền trường nhận diện được. Excel và CSV hỗ trợ chọn cột.')+'</p>'+btn('Tải CSV mẫu','template:'+mode));
}
function toInvoice(payload,mode,name){
  const {invoice:o}=payload,isBuy=mode==='buy';
  const otherTax=isBuy?o.sellerTax:o.buyerTax;
  const ownTax=isBuy?o.buyerTax:o.sellerTax;
  const shopTax=db.shopTax||'';
  return {kind:mode,number:o.number,serial:o.serial,date:o.date,party:isBuy?o.seller:o.buyer,tax:otherTax,total:o.total,net:o.net,vat:o.vat,lines:o.lines,note:o.note,source:name,
    warning:shopTax&&ownTax&&ownTax!==shopTax?'MST của hộ trên hóa đơn khác hồ sơ Gia Huệ. Kiểm tra lại chiều mua / bán trước khi lưu.':!o.number?'Chưa nhận diện được đủ thông tin. Điền lại từ chứng từ gốc.':''};
}
function invoiceQueue(sources,mode,errors){
  const rows=sources.map((x,i)=>cell(x.name)+cell(x.invoice?.number||'—')+cell(x.invoice?(mode==='buy'?x.invoice.seller:x.invoice.buyer):'Bảng dữ liệu')+'<td>'+btn('Kiểm tra / nhập','queue:'+i)+'</td>');
  invoiceQueue.pending={sources,mode,errors};
  currentForm=undefined;
  $('#modal-body').innerHTML='<div class="panel-head"><h2>Tệp chờ kiểm tra</h2>'+btn('Đóng','close')+'</div>'+errors.map(x=>'<p class="warn">'+esc(x)+'</p>').join('')+table(['Tệp','Hóa đơn','Đối tác',''],rows);
}
function mapGrid(payload,mode,account,index=0,headerIndex){
  const bank=mode==='bank', rows=payload.sheets[index].rows;
  const guessed=rows.findIndex(r=>find(r,'date')>=0&&find(r,bank?'note':'number')>=0);
  const ri=headerIndex??(guessed<0?0:guessed);
  const headers=rows[ri]||[];
  if(!rows.length)throw Error('Sheet này không có dữ liệu.');
  const labels=bank?{date:'Ngày',ref:'Mã giao dịch',note:'Diễn giải',in:'Tiền vào',out:'Tiền ra',signed:'Số tiền có dấu (+ thu, − chi)'}:{date:'Ngày',serial:'Ký hiệu',number:'Số hóa đơn',party:'Đối tác',tax:'MST đối tác',note:'Diễn giải / mặt hàng',qty:'Số lượng',price:'Đơn giá',net:'Tiền trước thuế',vat:'Thuế GTGT (số tiền)',total:'Tổng thanh toán'};
  const choices=[['','— Không chọn —'],...Array.from({length:Math.max(...rows.slice(0,Math.min(rows.length,ri+15)).map(x=>x.length),1)},(_,i)=>[String(i),(i+1)+' · '+(headers[i]??'Cột trống')])];
  form('Chọn cột · '+payload.name,select('sheet','Sheet',String(index),payload.sheets.map((s,i)=>[String(i),s.name]))+field('header','Dòng tiêu đề',ri+1,'number',true)+Object.entries(labels).map(([k,l])=>select(k,l,String(find(headers,k)),choices)).join(''),async(f)=>{
    if(!f.date||(bank?(!f.in&&!f.out&&!f.signed):(!f.number||!f.party||(!f.net&&!f.total))))throw Error('Chọn cột ngày và các trường bắt buộc của giao dịch / hóa đơn.');
    const col=(row,key)=>f[key]===''?'':row[Number(f[key])]??'';
    const accepted=[], rejected=[];
    rows.slice(ri+1).forEach((r,i)=>{
      const d=date(col(r,'date')), ref=String(col(r,bank?'ref':'number')).trim(), note=String(col(r,'note')).trim();
      if(!r.some(x=>String(x??'').trim())||(!d&&/^tổng/i.test(r.join(' ').trim())))return;
      const vin=money(col(r,'in')),vout=money(col(r,'out')),signed=money(col(r,'signed'));
      const party=String(col(r,'party')).trim(), vat=money(col(r,'vat')), total=money(col(r,'total'))||money(col(r,'net'))+vat;
      if(!d||(bank?(!note&&!ref||!Number.isFinite(vin+vout+signed)||vin<0||vout<0||vin&&vout||!(vin||vout||signed)):(!ref||!party||!Number.isFinite(total+vat)||!(total>0)||vat<0||vat>total||(f.net!==''&&Math.abs(money(col(r,'net'))+vat-total)>1)))){
        rejected.push(ri+i+2);return;
      }
      if(bank){const amount=vin||vout||Math.abs(signed),isIn=vin>0||(!vout&&signed>0);accepted.push({id:uid(),date:d,ref,note:note||ref,amount,to:isIn?account:'',from:isIn?'':account});}
      else{
        const lineNet=f.net===''?total-vat:money(col(r,'net'));
        const serial=String(col(r,'serial')).trim(),tax=String(col(r,'tax')).trim(),old=accepted.find(x=>x.number===ref&&x.serial===serial&&x.party===party&&x.tax===tax&&x.date===d);
        const line=note?{label:note,qty:f.qty===''?1:money(col(r,'qty')),price:f.price===''?lineNet:money(col(r,'price')),amount:lineNet}:null;
        if(old){old.net+=lineNet;old.vat+=vat;old.total+=total;if(line)old.lines.push(line);old.note=old.lines.map(x=>x.label).join(' / ');}
        else accepted.push({id:uid(),kind:mode,date:d,number:ref,serial,party,tax,total,net:lineNet,vat,note,lines:line?[line]:[],source:payload.name});
      }
    });
    previewImport(accepted,rejected,mode);return false;
  },'<p class="muted">'+(bank?'Dùng hai cột tiền vào / tiền ra hoặc một cột có dấu.':'Mỗi dòng là một hóa đơn hoặc mặt hàng. Các dòng cùng số, ký hiệu, đối tác và ngày được cộng vào một hóa đơn.')+'</p>');
  const editor=$('#editor');
  editor.elements.sheet.addEventListener('change',e=>mapGrid(payload,mode,account,Number(e.target.value)));
  editor.elements.header.addEventListener('change',e=>{
    const value=Number(e.target.value);
    if(value>=1&&value<=rows.length)mapGrid(payload,mode,account,index,value-1);
  });
}
function previewImport(rows,rejected,mode){
  const bank=mode==='bank', unique=[], skipped=[];
  for(const r of rows){
    const matches=x=>bank?sameMove(x,r):duplicateInvoice(x,r);
    if((bank?db.moves:db.invoices).some(matches)||unique.some(matches))skipped.push(r);
    else unique.push(r);
  }
  const err='<p class="muted">'+unique.length+' bản ghi mới · '+skipped.length+' bản ghi trùng</p>'+(rejected.length?'<p class="warn">Bỏ qua '+rejected.length+' dòng thiếu dữ liệu hoặc sai định dạng: '+esc(rejected.slice(0,25).join(', '))+'</p>':'');
  form('Kiểm tra trước khi nhập','<div class="wide">'+table(['Ngày',bank?'Mã':'Hóa đơn','Diễn giải',bank?'Chiều':'Đối tác','Số tiền'],unique.map(x=>cell(x.date)+cell(x.number||x.ref)+cell(x.note)+cell(bank?(x.from?'Chi':'Thu'):x.party)+amountCell(x.total??x.amount)))+'</div>',async()=>{
    if(!unique.length)throw Error('Không có bản ghi mới để lưu.');
    await commit(d=>(bank?d.moves:d.invoices).push(...unique),'Đã nhập '+unique.length+' bản ghi.');location.hash=mode;
  },err);
}
function validBackup(data){
  if(!data||!['invoices','moves','contracts','costs','accounts'].every(k=>Array.isArray(data[k])))return false;
  const ids=new Set();
  for(const key of ['invoices','moves','contracts','costs','accounts']){
    for(const row of data[key]){
      if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id))return false;
      ids.add(row.id);
      if(key!=='accounts'&&!date(row.date))return false;
      if(key==='accounts'&&(!['bank','cash'].includes(row.type)||!Number.isFinite(row.opening)))return false;
      if(key==='invoices'&&(!['buy','sell'].includes(row.kind)||!Number.isFinite(row.total)||!Array.isArray(row.lines)))return false;
      if(['moves','contracts','costs'].includes(key)&&!Number.isFinite(row.amount))return false;
    }
  }
  return data.accounts.some(x=>x.id==='cash'&&x.type==='cash')&&data.accounts.some(x=>x.id==='bank'&&x.type==='bank')&&data.moves.every(x=>(x.from||x.to)&&[x.from,x.to].filter(Boolean).every(id=>data.accounts.some(a=>a.id===id)));
}
$('#picker').addEventListener('change',async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file||pickMode!=='restore')return;
  try{
    const payload=JSON.parse(await file.text());
    if(!validBackup(payload))throw Error('File sao lưu không hợp lệ.');
    form('Khôi phục bản sao','<p class="wide warn">Bản sao này sẽ thay thế dữ liệu đang có trong sổ chung.</p>',()=>commit(d=>Object.assign(d,payload),'Đã khôi phục vào sổ chung.',true));
  }catch(e){notify(e.message);}
});
$('#modal').addEventListener('submit',async e=>{
  e.preventDefault();
  const el=e.target, submit=el.querySelector('[type=submit]'), save=currentForm;
  if(!save)return;
  submit.disabled=true;
  try{
    const f=Object.fromEntries([...new FormData(el)].filter(([key])=>!key.startsWith('line')).map(([k,v])=>[k,typeof v==='string'?v.trim():v]));
    if(await save(f,el)!==false){
      if(invoiceQueue.pending?.active!==undefined){
        const q=invoiceQueue.pending;q.sources.splice(q.active,1);delete q.active;
        if(q.sources.length){invoiceQueue(q.sources,q.mode,q.errors);return;}
        invoiceQueue.pending=null;
      }
      $('#modal').close();
    }
  }catch(e){notify(e.message);}
  finally{submit.disabled=false;}
});
document.addEventListener('change',e=>{
  const {id,value,name}=e.target;
  if(id==='month'||id==='group'){if(id==='month')month=value;else group=value;render();}
  if(name==='type'&&e.target.form?.elements.from)moveFields();
});
document.addEventListener('input',e=>{
  if(e.target.id==='search'){
    term=e.target.value;
    if(page==='ar'){
      const markup=debts();
      const view=$('#view');while(view.children.length>1)view.lastElementChild.remove();
      view.insertAdjacentHTML('beforeend',markup);
    }else $('#results').innerHTML=results();
  }
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action]');
  if(!b)return;
  const [action,type,id]=b.dataset.action.split(':');
  const forms={invoice:invoiceForm,move:moveForm,contract:contractForm,cost:costForm,account:accountForm};
  const collections={invoice:'invoices',move:'moves',contract:'contracts',cost:'costs',account:'accounts'};
  try{
    if(action==='login'){await cloud.login();return;}
    if(action==='logout'){await cloud.logout();return;}
    if(!ready)return;
    if(role==='viewer'&&['new','edit','pay','delete','import','restore','shop-tax','legacy'].includes(action)){
      notify('Tài khoản này có quyền xem và xuất dữ liệu.');return;
    }
    if(action==='members'){await members();return;}
    if(action==='activity'){await activity();return;}
    if(action==='legacy'){
      if(role!=='owner')throw Error('Chỉ chủ sổ được chuyển số liệu cũ.');
      const raw=localStorage.getItem(legacyKey);
      if(!raw)throw Error('Không thấy dữ liệu cũ ở trình duyệt và địa chỉ web này. Dùng Khôi phục bản sao nếu m có file JSON.');
      const old=JSON.parse(raw);
      if(!validBackup(old))throw Error('Không đọc được dữ liệu cũ.');
      form('Chuyển dữ liệu cũ','<p class="wide warn">Thay thế sổ chung bằng dữ liệu cũ đang lưu trên trình duyệt này?</p>',()=>commit(d=>Object.assign(d,old),'Đã chuyển dữ liệu vào sổ chung.',true));
      return;
    }
    if(action==='new')forms[type]();
    if(action==='edit')forms[type](db[collections[type]].find(x=>x.id===id));
    if(action==='pay')pay(type,id);
    if(action==='close'){
      const q=invoiceQueue.pending;
      if(q?.active!==undefined){invoiceQueue(q.sources,q.mode,q.errors);return;}
      invoiceQueue.pending=null;$('#modal').close();
    }
    if(action==='delete')confirmDelete(type,id);
    if(action==='addline')$('#lines').insertAdjacentHTML('beforeend',lineHtml());
    if(action==='remove-line')b.closest('.rowline').remove();
    if(action==='calc-lines'){
      const f=$('#editor');
      f.elements.net.value=sum(getLines(f),x=>x.amount);
      f.elements.total.value=Number(f.elements.net.value)+Number(f.elements.vat.value);
    }
    if(action==='clear'){term=month=group='';render();}
    if(action==='export')exportCurrent();
    if(action==='template')saveCsv(type==='bank'?'Mau_sao_ke':'Mau_hoa_don',[type==='bank'?bankHeaders:invoiceHeaders]);
    if(action==='import'){invoiceQueue.pending=null;importPanel(type);}
    if(action==='queue'){
      const q=invoiceQueue.pending,src=q.sources[Number(type)];q.active=Number(type);
      if(src.invoice)invoiceForm(toInvoice(src,q.mode,src.name));else mapGrid(src,q.mode);
    }
    if(action==='shop-tax'){
      form('Mã số thuế hộ kinh doanh',field('tax','Mã số thuế',db.shopTax||''),async(f)=>{
        if(f.tax&&!/^\d{10,14}$/.test(f.tax))throw Error('Nhập mã số thuế bằng 10–14 chữ số.');
        await commit(d=>d.shopTax=f.tax);
      },'<p class="muted">Dùng để kiểm tra chiều mua / bán khi nhập hóa đơn.</p>');
    }
    if(action==='backup')download('So_sach_Gia_Hue_'+today()+'.json',JSON.stringify(db,null,2),'application/json');
    if(action==='restore'){pickMode='restore';const file=$('#picker');file.accept='.json';file.click();}
  }catch(e){notify(e.message);}
});
$('#modal').addEventListener('cancel',()=>{invoiceQueue.pending=null;});
async function members(){
  const rows=await cloud.rpc('gia_hue_members');
  const labels={owner:'Chủ sổ',editor:'Nhập liệu',viewer:'Chỉ xem'};
  form('Thành viên',field('email','Email Google','','email',true)+
    select('role','Quyền','editor',[['editor','Nhập liệu'],['viewer','Chỉ xem'],['remove','Thu hồi quyền']]),
    async f=>{
      await cloud.rpc('gia_hue_member',{member_email:f.email,new_role:f.role==='remove'?null:f.role});
      notify('Đã cập nhật quyền.');
      await members();return false;
    },'<p class="muted">Sau khi được cấp quyền, thành viên mở cùng link và tự đăng nhập Google.</p>'+
    table(['Email','Quyền'],rows.map(x=>cell(x.email)+cell(labels[x.role]))));
}
async function activity(){
  const rows=await cloud.rpc('gia_hue_activity');
  const kinds={invoices:'Hóa đơn',moves:'Thu chi',contracts:'Hợp đồng',costs:'Chi phí',accounts:'Tài khoản'};
  const describe=x=>({invoices:doc, moves:id=>db.moves.find(m=>m.id===id),contracts:job,costs:expense,accounts:acc}[x.kind]?.(x.record_id));
  $('#modal-body').innerHTML='<div class="panel-head"><h2>Lịch sử thay đổi</h2>'+btn('Đóng','close')+'</div>'+
    table(['Thời gian','Thành viên','Thao tác','Bản ghi'],rows.map(x=>{
      const r=describe(x);
      return cell(new Date(x.at).toLocaleString('vi-VN'))+cell(x.actor)+cell(x.action)+cell(kinds[x.kind]+' · '+(r?.number||r?.code||r?.ref||r?.name||r?.note||x.record_id));
    }));
  currentForm=undefined;
  $('#modal').showModal();
}
function gate(message,signedIn=false){
  $('.layout').hidden=true;
  $('#gate').hidden=false;
  $('#gate').innerHTML='<article class="panel"><h1>Sổ sách Gia Huệ</h1><p>'+esc(message)+'</p>'+
    btn(signedIn?'Đổi tài khoản':'Đăng nhập bằng Google',signedIn?'logout':'login',true)+'</article>';
}
async function boot(){
  try{
    if(!await cloud.init()){gate('Đăng nhập bằng tài khoản Google đã được cấp quyền.');return;}
    accept(await cloud.rpc('gia_hue_read'));
    $('.layout').hidden=false;
    $('#gate').hidden=true;
    route();
    setInterval(async()=>{
      if(!ready||busy||$('#modal').open||document.hidden)return;
      try{
        const data=await cloud.rpc('gia_hue_read');
        if(busy||$('#modal').open||data.revision<rev)return;
        if(data.revision!==rev||data.role!==role){accept(data);render();}
      }catch(e){
        if(e.status===401||e.status===403){ready=false;db=empty();gate(e.message,true);}
      }
    },10000);
  }catch(e){gate(e.message,Boolean(cloud.email()));}
}
boot();

