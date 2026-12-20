(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const session=window.LPI_AUTH.readSession();
  if(session?.role==='admin')$('#adminLink').hidden=false;
  if(session?.role!=='torneo')return;
  const modal=$('#credentials'),form=$('#passwordForm'),notice=$('#passwordNotice');
  let required=false;
  $('#logout').hidden=false;
  if(session.isTestSession)$('#logout').textContent='Cerrar prueba';
  $('#logout').onclick=()=>session.isTestSession?window.close():window.LPI_AUTH.logout({redirect:true});
  $('#password').hidden=!!session.isTestSession;
  $('#password').onclick=()=>window.veranoPassword(false);
  window.veranoPassword=mandatory=>{
    required=mandatory;
    form.reset();
    notice.textContent=mandatory?'Actualizá tu contraseña para ingresar.':'';
    $('#cancelPassword').textContent=mandatory?'Salir':'Cancelar';
    if(!modal.open)modal.showModal();
  };
  $('#cancelPassword').onclick=()=>required?$('#logout').click():modal.close();
  modal.oncancel=e=>{if(required)e.preventDefault();};
  form.onsubmit=async e=>{
    e.preventDefault();
    const {oldPassword,newPassword,repeat}=Object.fromEntries(new FormData(form));
    if(newPassword!==repeat){notice.textContent='Las contraseñas no coinciden.';return;}
    const submit=form.querySelector('.primary');
    submit.disabled=true;
    try{
      const res=await fetch(window.APP_CONFIG.API_BASE_URL+'/api/torneo-organizador/change-password',{
        method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',
        body:JSON.stringify({oldPassword,newPassword})
      });
      const data=await res.json();
      if(!res.ok)throw new Error(data.error||'No se pudo actualizar la contraseña.');
      const current=window.LPI_AUTH.readSession();
      if(current?.role==='torneo')localStorage.setItem('lpi.session',JSON.stringify({...current,mustChangePassword:false}));
      form.reset();
      modal.close();
      if(required)location.reload();
    }catch(error){notice.textContent=error.message;}
    finally{submit.disabled=false;}
  };
})();
